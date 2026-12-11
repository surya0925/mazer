/**
 * Orders page (orders.html).
 *
 * State lives in one object and is mirrored to the URL query string, so a
 * filtered/sorted/paged view can be bookmarked or shared and survives reload.
 * Every state change → GET /orders?… → re-render. The detail modal uses
 * GET /orders/:id and PATCH /orders/:id to change an order's status.
 */
import { api, ORDER_STATUSES } from '../api.js'
import { fmt, html, initials, statusBadge, statusTone, skeleton, showError, toast, debounce, sourceLabel } from '../ui.js'

const $ = (sel, root = document) => root.querySelector(sel)
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)]

const DEFAULTS = { search: '', status: '', channel: '', sort: 'placedAt', dir: 'desc', page: 1, pageSize: 10 }
const state = { ...DEFAULTS }
let lastResult = null
let requestId = 0
let counts = null

// ---------- URL <-> state ----------

function readUrl() {
    const p = new URLSearchParams(location.search)
    for (const key of Object.keys(DEFAULTS)) {
        if (p.has(key)) state[key] = typeof DEFAULTS[key] === 'number' ? Number(p.get(key)) || DEFAULTS[key] : p.get(key)
    }
    return p.get('open')
}

function writeUrl() {
    const p = new URLSearchParams(location.search)
    for (const [key, def] of Object.entries(DEFAULTS)) {
        if (state[key] !== def && state[key] !== '') p.set(key, state[key])
        else p.delete(key)
    }
    p.delete('open')
    const qs = p.toString()
    history.replaceState(null, '', qs ? `?${qs}` : location.pathname)
}

function syncControls() {
    $('#f-search').value = state.search
    $('#f-channel').value = state.channel
    $('#f-size').value = String(state.pageSize)
    $$('#orders-table th[data-sort]').forEach((th) => {
        th.setAttribute('aria-sort', th.dataset.sort === state.sort ? (state.dir === 'asc' ? 'ascending' : 'descending') : 'none')
    })
    renderPills()
}

// ---------- rendering ----------

function renderPills() {
    const all = counts ? Object.values(counts).reduce((a, b) => a + b, 0) : null
    const pill = (value, label, n, tone = 'primary') => {
        const active = state.status === value
        return html`<button type="button" class="btn btn-sm ${active ? `btn-${tone}` : `btn-outline-${tone}`}" data-status="${value}" aria-pressed="${active}">
            ${label}${n != null ? html`<span class="count">${n}</span>` : ''}</button>`
    }
    $('#status-pills').innerHTML = [
        pill('', 'All', all),
        ...ORDER_STATUSES.map((s) => pill(s, s, counts?.[s], statusTone(s)))
    ].join('')
}

function renderRows(result) {
    const tbody = $('#orders-body')
    if (!result.data.length) {
        tbody.innerHTML = `<tr><td colspan="7"><div class="sp-empty"><i class="bi bi-inboxes"></i>No orders match these filters.</div></td></tr>`
        return
    }
    tbody.innerHTML = result.data.map((o) => html`
        <tr data-id="${o.id}" tabindex="0" aria-label="Open order ${o.id}">
            <td data-label="Order" class="fw-bold text-primary">${o.id}</td>
            <td data-label="Customer">
                <div class="d-flex align-items-center gap-2 justify-content-end justify-content-md-start">
                    <span class="sp-avatar d-none d-md-grid">${initials(o.customer?.name)}</span>
                    <div class="text-md-start">
                        <div class="fw-semibold">${o.customer?.name ?? '—'}</div>
                        <div class="small text-muted d-none d-md-block">${o.customer?.city ?? ''}</div>
                    </div>
                </div>
            </td>
            <td data-label="Placed" class="text-nowrap">${fmt.dateTime(o.placedAt)}</td>
            <td data-label="Channel">${o.channel}</td>
            <td data-label="Items"><span>${o.itemCount} × <span class="text-muted">${o.items[0]?.product?.name ?? ''}${o.items.length > 1 ? ` +${o.items.length - 1}` : ''}</span></span></td>
            <td data-label="Status">${statusBadge(o.status)}</td>
            <td data-label="Total" class="num fw-bold">${fmt.currency(o.total)}</td>
        </tr>`).join('')
}

function renderPagination({ page, pages, total, pageSize }) {
    const from = total ? (page - 1) * pageSize + 1 : 0
    const to = Math.min(total, page * pageSize)
    $('#page-info').textContent = `Page ${page} of ${pages}`
    $('#result-summary').textContent = total
        ? `Showing ${from}–${to} of ${fmt.number(total)} orders · ${fmt.currency(lastResult.revenue)} in revenue (excl. cancelled/refunded)`
        : 'No results'

    // Compact page list: 1 … (p-1) p (p+1) … N
    const nums = [...new Set([1, page - 1, page, page + 1, pages])].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b)
    const items = []
    const item = (label, target, { disabled = false, active = false, aria = '' } = {}) =>
        html`<li class="page-item ${disabled ? 'disabled' : ''} ${active ? 'active' : ''}">
            <button type="button" class="page-link" data-page="${target}" ${disabled ? 'disabled' : ''} ${active ? 'aria-current="page"' : ''} aria-label="${aria || `Page ${label}`}">${label}</button></li>`
    items.push(item('‹', page - 1, { disabled: page === 1, aria: 'Previous page' }))
    nums.forEach((n, i) => {
        if (i && n - nums[i - 1] > 1) items.push('<li class="page-item disabled"><span class="page-link">…</span></li>')
        items.push(item(n, n, { active: n === page }))
    })
    items.push(item('›', page + 1, { disabled: page === pages, aria: 'Next page' }))
    $('#pagination').innerHTML = items.join('')
}

// ---------- data ----------

async function load() {
    const id = ++requestId // ignore responses that arrive after a newer request
    writeUrl()
    syncControls()
    $('#orders-body').innerHTML = `<tr><td colspan="7">${skeleton(5)}</td></tr>`
    try {
        const result = await api.getOrders(state)
        if (id !== requestId) return
        lastResult = result
        state.page = result.page // server may clamp an out-of-range page
        renderRows(result)
        renderPagination(result)
        writeUrl()
    } catch (err) {
        if (id !== requestId) return
        const cell = document.createElement('td')
        cell.colSpan = 7
        $('#orders-body').replaceChildren(document.createElement('tr'))
        $('#orders-body tr').append(cell)
        showError(cell, err, load)
        $('#result-summary').textContent = ''
    }
}

async function loadCounts() {
    try {
        counts = (await api.getSummary()).statusCounts
        renderPills()
    } catch { /* pills still work without counts */ }
}

const update = (patch) => {
    Object.assign(state, patch)
    load()
}

// ---------- detail modal ----------

const modalEl = $('#order-modal')
const modal = window.bootstrap.Modal.getOrCreateInstance(modalEl)
let currentOrder = null

function renderOrder(o) {
    $('#order-modal-title').innerHTML = html`${o.id} <span class="ms-2">${statusBadge(o.status)}</span>`
    $('#order-modal-body').innerHTML = html`
        <div class="row g-3 mb-3">
            <div class="col-12 col-md-6">
                <div class="p-3 rounded bg-body-tertiary h-100">
                    <div class="small text-muted fw-bold mb-2">CUSTOMER</div>
                    <div class="d-flex gap-2 align-items-center">
                        <span class="sp-avatar">${initials(o.customer?.name)}</span>
                        <div>
                            <div class="fw-bold">${o.customer?.name}</div>
                            <div class="small"><a href="mailto:${o.customer?.email}">${o.customer?.email}</a></div>
                            <div class="small text-muted">${o.customer?.city}, ${o.customer?.state} · ${o.customer?.tier} member</div>
                        </div>
                    </div>
                </div>
            </div>
            <div class="col-12 col-md-6">
                <div class="p-3 rounded bg-body-tertiary h-100 small">
                    <div class="text-muted fw-bold mb-2">ORDER</div>
                    <div class="d-flex justify-content-between"><span>Placed</span><span>${fmt.dateTime(o.placedAt)}</span></div>
                    <div class="d-flex justify-content-between"><span>Channel</span><span>${o.channel}</span></div>
                    <div class="d-flex justify-content-between"><span>Payment</span><span>${o.payment}</span></div>
                </div>
            </div>
        </div>
        <div class="table-responsive">
            <table class="table table-sm align-middle mb-0">
                <thead><tr><th>Product</th><th class="text-end">Qty</th><th class="text-end">Price</th><th class="text-end">Line total</th></tr></thead>
                <tbody>${o.items.map((it) => html`
                    <tr>
                        <td><div class="fw-semibold">${it.product?.name}</div><div class="small text-muted">${it.product?.sku}</div></td>
                        <td class="text-end">${it.qty}</td>
                        <td class="text-end">${fmt.currency(it.price)}</td>
                        <td class="text-end">${fmt.currency(it.lineTotal)}</td>
                    </tr>`)}</tbody>
                <tfoot class="small">
                    <tr><td colspan="3" class="text-end">Subtotal</td><td class="text-end">${fmt.currency(o.subtotal)}</td></tr>
                    <tr><td colspan="3" class="text-end">Shipping</td><td class="text-end">${o.shipping ? fmt.currency(o.shipping) : 'Free'}</td></tr>
                    ${o.discount ? html`<tr><td colspan="3" class="text-end">Discount</td><td class="text-end text-success">−${fmt.currency(o.discount)}</td></tr>` : ''}
                    <tr class="fs-6"><td colspan="3" class="text-end fw-bold">Total</td><td class="text-end fw-bold">${fmt.currency(o.total)}</td></tr>
                </tfoot>
            </table>
        </div>`
    $('#status-select').innerHTML = ORDER_STATUSES.map((s) => html`<option ${s === o.status ? 'selected' : ''}>${s}</option>`).join('')
    $('#status-select').disabled = false
    $('#status-save').disabled = false
}

async function openOrder(id) {
    currentOrder = null
    $('#order-modal-title').textContent = id
    $('#order-modal-body').innerHTML = skeleton(6)
    $('#status-select').disabled = true
    $('#status-save').disabled = true
    modal.show()
    try {
        currentOrder = (await api.getOrder(id)).data
        renderOrder(currentOrder)
    } catch (err) {
        showError($('#order-modal-body'), err, () => openOrder(id))
    }
}

$('#status-form').addEventListener('submit', async (e) => {
    e.preventDefault()
    if (!currentOrder) return
    const status = $('#status-select').value
    if (status === currentOrder.status) return toast('Status unchanged', 'info')
    const btn = $('#status-save')
    btn.disabled = true
    btn.innerHTML = '<span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span> Saving'
    try {
        currentOrder = (await api.updateOrderStatus(currentOrder.id, status)).data
        renderOrder(currentOrder)
        toast(`${currentOrder.id} marked as ${status}`)
        load()
        loadCounts()
    } catch (err) {
        toast(err.message, 'danger')
    } finally {
        btn.disabled = false
        btn.textContent = 'Save'
    }
})

// ---------- CSV export (all pages of the current filter) ----------

async function exportCsv() {
    const btn = $('#export-csv')
    btn.disabled = true
    try {
        const rows = []
        let page = 1, pages = 1
        do {
            const r = await api.getOrders({ ...state, page, pageSize: 100 })
            rows.push(...r.data)
            pages = r.pages
        } while (++page <= pages)
        const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`
        const header = ['Order', 'Placed', 'Customer', 'Email', 'City', 'Channel', 'Payment', 'Status', 'Items', 'Total']
        const lines = rows.map((o) => [o.id, o.placedAt, o.customer?.name, o.customer?.email, o.customer?.city, o.channel, o.payment, o.status, o.itemCount, o.total].map(cell).join(','))
        const blob = new Blob([[header.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' })
        const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `shoppulse-orders${state.status ? `-${state.status.toLowerCase()}` : ''}.csv` })
        a.click()
        URL.revokeObjectURL(a.href)
        toast(`Exported ${rows.length} orders`)
    } catch (err) {
        toast(err.message, 'danger')
    } finally {
        btn.disabled = false
    }
}

// ---------- wiring ----------

$('#f-search').addEventListener('input', debounce((e) => update({ search: e.target.value, page: 1 }), 300))
$('#f-channel').addEventListener('change', (e) => update({ channel: e.target.value, page: 1 }))
$('#f-size').addEventListener('change', (e) => update({ pageSize: Number(e.target.value), page: 1 }))
$('#f-clear').addEventListener('click', () => update({ ...DEFAULTS }))
$('#status-pills').addEventListener('click', (e) => {
    const b = e.target.closest('[data-status]')
    if (b) update({ status: b.dataset.status, page: 1 })
})
$('#pagination').addEventListener('click', (e) => {
    const b = e.target.closest('[data-page]')
    if (b && !b.disabled) update({ page: Number(b.dataset.page) })
})

const sortBy = (th) => {
    const key = th.dataset.sort
    update({ sort: key, dir: state.sort === key && state.dir === 'desc' ? 'asc' : 'desc', page: 1 })
}
$$('#orders-table th[data-sort]').forEach((th) => {
    th.addEventListener('click', () => sortBy(th))
    th.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); sortBy(th) } })
})

const tbody = $('#orders-body')
tbody.addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-id]')
    if (tr) openOrder(tr.dataset.id)
})
tbody.addEventListener('keydown', (e) => {
    const tr = e.target.closest('tr[data-id]')
    if (tr && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openOrder(tr.dataset.id) }
})

$('#export-csv').addEventListener('click', exportCsv)

if (api.config.mode === 'local') {
    const reset = $('#reset-local')
    reset.classList.remove('d-none')
    reset.addEventListener('click', () => {
        api.reset()
        toast('Local edits cleared', 'info')
        load()
        loadCounts()
    })
}
$('#orders-subtitle').textContent = `Search, filter and update customer orders · Source: ${sourceLabel(api.config)}`

const openId = readUrl()
load()
loadCounts()
if (openId) openOrder(openId)
