/**
 * Pure data-access logic shared by the browser (local mode) and the Node mock
 * server (mock-server/server.mjs). No DOM, no fetch — just functions that take
 * the parsed data.json and return the exact shapes the API endpoints return.
 * Keeping it in one place guarantees "local JSON" and "HTTP endpoint" modes
 * render identical numbers.
 */

export const ORDER_STATUSES = ['Pending', 'Processing', 'Shipped', 'Delivered', 'Cancelled', 'Refunded']
export const OPEN_STATUSES = ['Pending', 'Processing']
const NON_REVENUE = ['Cancelled', 'Refunded']

const indexBy = (arr, key = 'id') => Object.fromEntries(arr.map((x) => [x[key], x]))
const pct = (curr, prev) => (prev ? ((curr - prev) / prev) * 100 : 0)
const daysInMonth = (yyyyMm) => {
    const [y, m] = yyyyMm.split('-').map(Number)
    return new Date(y, m, 0).getDate()
}

/** Joins an order with its customer and product records. */
export function expandOrder(db, order) {
    const products = indexBy(db.products)
    const customers = indexBy(db.customers)
    return {
        ...order,
        customer: customers[order.customerId] ?? null,
        items: order.items.map((it) => ({ ...it, product: products[it.productId] ?? null, lineTotal: it.qty * it.price })),
        itemCount: order.items.reduce((s, it) => s + it.qty, 0)
    }
}

/**
 * KPI cards. The current month is usually partial (month-to-date), so it is
 * compared against the previous month pro-rated to the same number of days —
 * otherwise every KPI would show a misleading drop early in the month.
 */
export function getKpis(db) {
    const hist = db.salesHistory
    const curr = hist[hist.length - 1]
    const prev = hist[hist.length - 2]
    const asOf = new Date(db.meta.asOf)
    const elapsed = asOf.getDate()
    const ratio = Math.min(1, elapsed / daysInMonth(prev.month))
    const prevRevenue = prev.revenue * ratio
    const prevOrders = prev.orders * ratio

    const monthStart = `${curr.month}-01`
    const newCustomers = db.customers.filter((c) => c.joined >= monthStart).length
    const prevMonthStart = `${prev.month}-01`
    const prevNewCustomers = db.customers.filter((c) => {
        const day = Number(c.joined.slice(8, 10))
        return c.joined >= prevMonthStart && c.joined < monthStart && day <= elapsed
    }).length

    const aov = curr.revenue / Math.max(1, curr.orders)
    const prevAov = prev.revenue / Math.max(1, prev.orders)

    return [
        { id: 'revenue', label: 'Revenue (MTD)', value: curr.revenue, change: pct(curr.revenue, prevRevenue), format: 'currency', icon: 'bi-currency-rupee', tone: 'teal' },
        { id: 'orders', label: 'Orders (MTD)', value: curr.orders, change: pct(curr.orders, prevOrders), format: 'number', icon: 'bi-bag-check-fill', tone: 'indigo' },
        { id: 'aov', label: 'Avg. order value', value: aov, change: pct(aov, prevAov), format: 'currency', icon: 'bi-receipt', tone: 'amber' },
        { id: 'customers', label: 'New customers', value: newCustomers, change: pct(newCustomers, prevNewCustomers || 1), format: 'number', icon: 'bi-person-plus-fill', tone: 'rose', total: db.customers.length }
    ]
}

/** Revenue / orders series for the last `months` months (1–12). */
export function getSalesSeries(db, months = 12) {
    const n = Math.max(1, Math.min(db.salesHistory.length, Number(months) || 12))
    return db.salesHistory.slice(-n)
}

/** Share of revenue by sales channel, from order-level data. */
export function getChannelBreakdown(db) {
    const totals = {}
    for (const o of db.orders) {
        if (NON_REVENUE.includes(o.status)) continue
        totals[o.channel] = (totals[o.channel] ?? 0) + o.total
    }
    return Object.entries(totals)
        .map(([channel, revenue]) => ({ channel, revenue }))
        .sort((a, b) => b.revenue - a.revenue)
}

/** Best sellers by revenue over the order sample. */
export function getTopProducts(db, limit = 5) {
    const products = indexBy(db.products)
    const agg = {}
    for (const o of db.orders) {
        if (NON_REVENUE.includes(o.status)) continue
        for (const it of o.items) {
            agg[it.productId] ??= { units: 0, revenue: 0 }
            agg[it.productId].units += it.qty
            agg[it.productId].revenue += it.qty * it.price
        }
    }
    const rows = Object.entries(agg).map(([id, v]) => ({ ...products[id], ...v }))
    rows.sort((a, b) => b.revenue - a.revenue)
    const max = rows[0]?.revenue || 1
    return rows.slice(0, limit).map((r) => ({ ...r, share: (r.revenue / max) * 100 }))
}

export function getLowStock(db) {
    return db.products
        .filter((p) => p.stock <= p.reorderLevel)
        .sort((a, b) => a.stock - b.stock)
        .map((p) => ({ ...p, level: p.stock === 0 ? 'out' : p.stock <= p.reorderLevel / 2 ? 'critical' : 'low' }))
}

export function getStatusCounts(db) {
    const counts = Object.fromEntries(ORDER_STATUSES.map((s) => [s, 0]))
    for (const o of db.orders) counts[o.status] = (counts[o.status] ?? 0) + 1
    return counts
}

/** Everything the dashboard needs in one round-trip (GET /api/summary). */
export function getSummary(db) {
    const curr = db.salesHistory[db.salesHistory.length - 1]
    return {
        meta: db.meta,
        kpis: getKpis(db),
        target: { goal: db.meta.monthlyRevenueTarget, achieved: curr.revenue, month: curr.month },
        channels: getChannelBreakdown(db),
        topProducts: getTopProducts(db),
        lowStock: getLowStock(db),
        statusCounts: getStatusCounts(db),
        recentOrders: db.orders.slice(0, 6).map((o) => expandOrder(db, o))
    }
}

const SORTERS = {
    id: (o) => o.id,
    placedAt: (o) => o.placedAt,
    customer: (o) => o.customer?.name ?? '',
    total: (o) => o.total,
    status: (o) => ORDER_STATUSES.indexOf(o.status),
    channel: (o) => o.channel
}

/**
 * GET /api/orders — filter, sort and paginate.
 * @param {object} q { search, status, channel, sort, dir, page, pageSize }
 */
export function queryOrders(db, q = {}) {
    const search = String(q.search ?? '').trim().toLowerCase()
    const status = q.status || ''
    const channel = q.channel || ''
    const sort = SORTERS[q.sort] ? q.sort : 'placedAt'
    const dir = q.dir === 'asc' ? 1 : -1
    const pageSize = Math.max(1, Math.min(100, Number(q.pageSize) || 10))

    let rows = db.orders.map((o) => expandOrder(db, o))
    if (status) rows = rows.filter((o) => o.status === status)
    if (channel) rows = rows.filter((o) => o.channel === channel)
    if (search) {
        rows = rows.filter((o) =>
            [o.id, o.customer?.name, o.customer?.email, o.customer?.city, ...o.items.map((i) => i.product?.name)]
                .some((v) => v && v.toLowerCase().includes(search))
        )
    }

    const key = SORTERS[sort]
    rows.sort((a, b) => {
        const x = key(a), y = key(b)
        return (x > y ? 1 : x < y ? -1 : 0) * dir
    })

    const total = rows.length
    const pages = Math.max(1, Math.ceil(total / pageSize))
    const page = Math.min(Math.max(1, Number(q.page) || 1), pages)
    return {
        data: rows.slice((page - 1) * pageSize, page * pageSize),
        total, page, pageSize, pages, sort, dir: dir === 1 ? 'asc' : 'desc',
        revenue: rows.filter((o) => !NON_REVENUE.includes(o.status)).reduce((s, o) => s + o.total, 0)
    }
}

export function getOrder(db, id) {
    const o = db.orders.find((x) => x.id === id)
    return o ? expandOrder(db, o) : null
}

/** PATCH /api/orders/:id — only the status is editable. Mutates `db`. */
export function updateOrder(db, id, patch = {}) {
    const o = db.orders.find((x) => x.id === id)
    if (!o) return { error: 'Order not found', status: 404 }
    if (patch.status !== undefined) {
        if (!ORDER_STATUSES.includes(patch.status)) return { error: `Invalid status "${patch.status}"`, status: 422 }
        o.status = patch.status
    }
    return { data: expandOrder(db, o) }
}

/** GET /api/products — with optional category/search/stock filters. */
export function queryProducts(db, q = {}) {
    const search = String(q.search ?? '').trim().toLowerCase()
    const sold = Object.fromEntries(getTopProducts(db, Infinity).map((p) => [p.id, p.units]))
    let rows = db.products.map((p) => ({
        ...p,
        unitsSold: sold[p.id] ?? 0,
        stockState: p.stock === 0 ? 'out' : p.stock <= p.reorderLevel ? 'low' : 'ok'
    }))
    if (q.category) rows = rows.filter((p) => p.category === q.category)
    // 'low' = needs reordering (includes out of stock); 'out' = zero units
    if (q.stock === 'low') rows = rows.filter((p) => p.stockState !== 'ok')
    else if (q.stock) rows = rows.filter((p) => p.stockState === q.stock)
    if (search) rows = rows.filter((p) => `${p.name} ${p.sku}`.toLowerCase().includes(search))
    return { data: rows, categories: [...new Set(db.products.map((p) => p.category))].sort() }
}
