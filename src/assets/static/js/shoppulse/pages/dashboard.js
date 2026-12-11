/**
 * Dashboard page (index.html).
 * One GET /summary call feeds the KPI cards, target ring, channel donut, top
 * products, inventory alerts and recent orders; the sales chart has its own
 * GET /sales?months=N call so the 3M/6M/12M toggle re-fetches only that card.
 */
import { api } from '../api.js'
import {
    fmt, html, raw, esc, initials, statusBadge, skeleton, showError, setLocale,
    chartBase, onThemeChange, sourceLabel, CATEGORY_ICON
} from '../ui.js'

const $ = (sel) => document.querySelector(sel)
const charts = {}
let summary = null
let salesSeries = null

// ---------- renderers ----------

function renderKpis(kpis) {
    $('#kpi-row').innerHTML = kpis.map((k) => {
        const value = k.format === 'currency' ? fmt.currency(k.value, { compact: k.value >= 1e5 }) : fmt.number(k.value)
        const up = k.change >= 0
        const foot = k.id === 'customers' ? `${fmt.number(k.total)} customers in total` : 'vs. same days last month'
        return html`
        <div class="col-12 col-sm-6 col-xl-3">
            <div class="card kpi-card">
                <div class="card-body">
                    <div class="kpi-icon tone-${k.tone}"><i class="bi ${k.icon}"></i></div>
                    <div>
                        <div class="kpi-label">${k.label}</div>
                        <div class="kpi-value" title="${k.format === 'currency' ? fmt.currency(k.value) : value}">${value}</div>
                        <div class="kpi-foot">
                            <span class="delta ${up ? 'up' : 'down'}"><i class="bi bi-arrow-${up ? 'up' : 'down'}-short"></i>${fmt.percent(Math.abs(k.change)).replace('+', '')}</span>
                            ${foot}
                        </div>
                    </div>
                </div>
            </div>
        </div>`
    }).join('')
}

function renderSalesChart() {
    const opts = {
        ...chartBase(),
        chart: { ...chartBase().chart, type: 'line', height: 320 },
        series: [
            { name: 'Revenue', type: 'area', data: salesSeries.map((s) => s.revenue) },
            { name: 'Orders', type: 'column', data: salesSeries.map((s) => s.orders) }
        ],
        stroke: { width: [3, 0], curve: 'smooth' },
        fill: { type: 'solid', opacity: [0.16, 0.85] },
        markers: { size: [4, 0], strokeWidth: 0, hover: { size: 6 } },
        plotOptions: { bar: { columnWidth: salesSeries.length > 6 ? '38%' : '24%', borderRadius: 4 } },
        // The current month is partial, so label it "MTD" rather than let the dip look like a crash.
        xaxis: { categories: salesSeries.map((s) => fmt.month(s.month) + (s.month === summary?.target.month ? ' (MTD)' : '')) },
        yaxis: [
            { title: { text: 'Revenue' }, labels: { formatter: (v) => fmt.currency(v, { compact: true }) } },
            { opposite: true, title: { text: 'Orders' }, labels: { formatter: (v) => fmt.number(v) } }
        ],
        tooltip: {
            ...chartBase().tooltip,
            shared: true,
            y: { formatter: (v, { seriesIndex }) => (seriesIndex === 0 ? fmt.currency(v) : `${fmt.number(v)} orders`) }
        },
        responsive: [{ breakpoint: 576, options: { chart: { height: 260 }, yaxis: [{ labels: { formatter: (v) => fmt.currency(v, { compact: true }) } }, { opposite: true, show: false }] } }]
    }
    mountChart('sales', '#chart-sales', opts)
}

function renderTarget({ goal, achieved, month }) {
    const pct = Math.min(100, (achieved / goal) * 100)
    $('#target-month').textContent = fmt.month(month)
    mountChart('target', '#chart-target', {
        ...chartBase(),
        chart: { ...chartBase().chart, type: 'radialBar', height: 260 },
        series: [Math.round(pct * 10) / 10],
        plotOptions: {
            radialBar: {
                hollow: { size: '62%' },
                track: { background: 'rgba(127,127,127,.15)' },
                dataLabels: {
                    name: { show: true, offsetY: 22, fontSize: '13px' },
                    value: { offsetY: -12, fontSize: '28px', fontWeight: 800, formatter: (v) => `${v}%` }
                }
            }
        },
        labels: ['of target'],
        stroke: { lineCap: 'round' }
    })
    $('#target-text').innerHTML = html`
        <p class="mb-1"><strong>${fmt.currency(achieved)}</strong> of ${fmt.currency(goal)}</p>
        <p class="text-muted small mb-0">${fmt.currency(Math.max(0, goal - achieved))} to go this month</p>`
}

function renderChannels(channels) {
    mountChart('channels', '#chart-channels', {
        ...chartBase(),
        chart: { ...chartBase().chart, type: 'donut', height: 280 },
        series: channels.map((c) => c.revenue),
        labels: channels.map((c) => c.channel),
        legend: { position: 'bottom', fontWeight: 600 },
        stroke: { width: 0 },
        plotOptions: {
            pie: {
                donut: {
                    size: '68%',
                    labels: { show: true, total: { show: true, label: 'Order sample', formatter: (w) => fmt.currency(w.globals.seriesTotals.reduce((a, b) => a + b, 0), { compact: true }) }, value: { formatter: (v) => fmt.currency(Number(v), { compact: true }) } }
                }
            }
        },
        tooltip: { ...chartBase().tooltip, y: { formatter: (v) => fmt.currency(v) } }
    })
}

function renderTopProducts(rows) {
    $('#top-products').innerHTML = `<ul class="sp-list">${rows.map((p, i) => html`
        <li>
            <span class="sp-avatar">${i + 1}</span>
            <div class="grow">
                <div class="d-flex justify-content-between gap-2">
                    <span class="title">${p.name}</span>
                    <strong class="text-nowrap">${fmt.currency(p.revenue, { compact: true })}</strong>
                </div>
                <div class="meta">${p.category} · ${fmt.number(p.units)} units</div>
                <div class="progress" role="progressbar" aria-label="${p.name} share" aria-valuenow="${Math.round(p.share)}" aria-valuemin="0" aria-valuemax="100">
                    <div class="progress-bar" style="width:${p.share.toFixed(1)}%"></div>
                </div>
            </div>
        </li>`).join('')}</ul>`
}

function renderLowStock(rows) {
    if (!rows.length) {
        $('#low-stock').innerHTML = '<div class="sp-empty"><i class="bi bi-check2-circle text-success"></i>All products are above their reorder level.</div>'
        return
    }
    const tone = { out: 'danger', critical: 'warning', low: 'info' }
    const label = { out: 'Out of stock', critical: 'Critical', low: 'Low' }
    $('#low-stock').innerHTML = `<ul class="sp-list">${rows.map((p) => html`
        <li>
            <span class="sp-avatar"><i class="bi bi-${CATEGORY_ICON[p.category] ?? 'box'}"></i></span>
            <div class="grow">
                <div class="title">${p.name}</div>
                <div class="meta">${p.sku} · reorder at ${p.reorderLevel}</div>
            </div>
            <div class="text-end text-nowrap">
                <div class="fw-bold">${p.stock} left</div>
                <span class="badge bg-${tone[p.level]}-subtle text-${tone[p.level]}-emphasis">${label[p.level]}</span>
            </div>
        </li>`).join('')}</ul>`
}

function renderRecentOrders(orders, asOf) {
    $('#recent-orders').innerHTML = orders.map((o) => html`
        <tr>
            <td data-label="Order"><a href="orders.html?open=${encodeURIComponent(o.id)}" class="fw-bold">${o.id}</a></td>
            <td data-label="Customer">
                <div class="d-flex align-items-center gap-2 justify-content-end justify-content-md-start">
                    <span class="sp-avatar d-none d-md-grid">${initials(o.customer?.name)}</span>
                    <span>${o.customer?.name ?? '—'}</span>
                </div>
            </td>
            <td data-label="Placed"><span title="${fmt.dateTime(o.placedAt)}">${fmt.relative(o.placedAt, asOf)}</span></td>
            <td data-label="Channel">${o.channel}</td>
            <td data-label="Status">${statusBadge(o.status)}</td>
            <td data-label="Total" class="num fw-bold">${fmt.currency(o.total)}</td>
        </tr>`).join('')
}

// ---------- charts lifecycle ----------

function mountChart(key, selector, options) {
    charts[key]?.destroy()
    const el = $(selector)
    el.innerHTML = ''
    charts[key] = new window.ApexCharts(el, options)
    charts[key].render()
}

// ---------- data loading ----------

async function loadSales(months) {
    const el = $('#chart-sales')
    charts.sales?.destroy(); charts.sales = null
    el.innerHTML = skeleton(6)
    try {
        salesSeries = (await api.getSales(months)).data
        renderSalesChart()
    } catch (err) {
        showError(el, err, () => loadSales(months))
    }
}

async function loadSummary() {
    const targets = ['#top-products', '#low-stock', '#chart-channels', '#chart-target']
    targets.forEach((s) => { $(s).innerHTML = skeleton(4) })
    $('#recent-orders').innerHTML = `<tr><td colspan="6">${skeleton(3)}</td></tr>`
    try {
        summary = await api.getSummary()
        setLocale(summary.meta)
        $('#dash-subtitle').textContent = `${summary.meta.store} · data as of ${fmt.dateTime(summary.meta.asOf)} · Source: ${sourceLabel(api.config)}`
        renderKpis(summary.kpis)
        renderTarget(summary.target)
        renderChannels(summary.channels)
        renderTopProducts(summary.topProducts)
        renderLowStock(summary.lowStock)
        renderRecentOrders(summary.recentOrders, summary.meta.asOf)
        if (salesSeries && charts.sales) renderSalesChart() // re-label the MTD month if sales arrived first
    } catch (err) {
        $('#dash-subtitle').innerHTML = html`<span class="text-danger">${err.message}</span>`
        $('#kpi-row').innerHTML = ''
        targets.forEach((s) => showError($(s), err, refresh))
        $('#recent-orders').innerHTML = ''
    }
}

const currentRange = () => Number(document.querySelector('#sales-range input:checked')?.value ?? 12)

async function refresh() {
    const btn = $('#dash-refresh')
    btn.disabled = true
    await Promise.all([loadSummary(), loadSales(currentRange())])
    btn.disabled = false
}

// ---------- wiring ----------

$('#sales-range').addEventListener('change', (e) => loadSales(Number(e.target.value)))
$('#dash-refresh').addEventListener('click', refresh)
onThemeChange(() => {
    // Rebuild charts so axis/grid/tooltip colours follow light/dark mode.
    if (salesSeries) renderSalesChart()
    if (summary) { renderTarget(summary.target); renderChannels(summary.channels) }
})

refresh()

// Expose for debugging in the console.
window.shoppulse = { api, esc, raw }
