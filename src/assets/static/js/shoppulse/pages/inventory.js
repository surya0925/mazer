/**
 * Inventory page (inventory.html) — product cards from GET /products,
 * filtered by search, category and stock state (?stock=low deep-links here
 * from the dashboard's "Inventory alerts" card).
 */
import { api } from '../api.js'
import { fmt, html, skeleton, showError, debounce, sourceLabel, CATEGORY_ICON } from '../ui.js'

const $ = (sel) => document.querySelector(sel)
const state = { search: '', category: '', stock: new URLSearchParams(location.search).get('stock') ?? '' }
let categoriesFilled = false
let requestId = 0

const STOCK = {
    ok: ['success', 'In stock'],
    low: ['warning', 'Low stock'],
    out: ['danger', 'Out of stock']
}

const stars = (rating) => {
    const full = Math.round(rating)
    return html`<span class="text-warning" aria-label="Rated ${rating} out of 5">${Array.from({ length: 5 }, (_, i) =>
        html`<i class="bi bi-star${i < full ? '-fill' : ''}"></i>`)}</span> <span class="small text-muted">${rating.toFixed(1)}</span>`
}

function card(p) {
    const [tone, label] = STOCK[p.stockState]
    // Bar scale: 4× the reorder level (or current stock if higher) = full.
    const cap = Math.max(p.reorderLevel * 4, p.stock)
    const pct = cap ? (p.stock / cap) * 100 : 0
    return html`
    <div class="col-12 col-sm-6 col-lg-4 col-xxl-3">
        <div class="card product-card">
            <div class="card-body">
                <div class="product-thumb mb-3"><i class="bi bi-${CATEGORY_ICON[p.category] ?? 'box'}"></i></div>
                <div class="d-flex justify-content-between align-items-start gap-2 mb-1">
                    <h5 class="mb-0 fs-6 fw-bold">${p.name}</h5>
                    <span class="badge bg-${tone}-subtle text-${tone}-emphasis text-nowrap">${label}</span>
                </div>
                <div class="small text-muted mb-2">${p.sku} · ${p.category}</div>
                <div class="d-flex justify-content-between align-items-center mb-3">
                    <span class="price">${fmt.currency(p.price)}</span>
                    ${stars(p.rating)}
                </div>
                <div class="d-flex justify-content-between small mb-1">
                    <span><strong>${fmt.number(p.stock)}</strong> in stock</span>
                    <span class="text-muted">reorder at ${p.reorderLevel}</span>
                </div>
                <div class="progress" role="progressbar" aria-label="Stock level" aria-valuenow="${p.stock}" aria-valuemin="0" aria-valuemax="${cap}">
                    <div class="progress-bar bg-${tone}" style="width:${pct.toFixed(1)}%"></div>
                </div>
                <div class="small text-muted mt-2"><i class="bi bi-graph-up-arrow me-1"></i>${fmt.number(p.unitsSold)} units sold in the order sample</div>
            </div>
        </div>
    </div>`
}

async function load() {
    const id = ++requestId
    const grid = $('#inv-grid')
    grid.innerHTML = Array.from({ length: 4 }, () =>
        `<div class="col-12 col-sm-6 col-lg-4 col-xxl-3"><div class="card product-card"><div class="card-body">${skeleton(5)}</div></div></div>`).join('')
    const p = new URLSearchParams(location.search)
    state.stock ? p.set('stock', state.stock) : p.delete('stock')
    history.replaceState(null, '', p.toString() ? `?${p}` : location.pathname)
    try {
        const { data, categories } = await api.getProducts(state)
        if (id !== requestId) return
        if (!categoriesFilled) {
            $('#inv-category').insertAdjacentHTML('beforeend', categories.map((c) => html`<option>${c}</option>`).join(''))
            categoriesFilled = true
        }
        const units = data.reduce((s, x) => s + x.stock, 0)
        const value = data.reduce((s, x) => s + x.stock * x.price, 0)
        $('#inv-summary').textContent = `${data.length} products · ${fmt.number(units)} units on hand · ${fmt.currency(value)} stock value`
        grid.innerHTML = data.length
            ? data.map(card).join('')
            : '<div class="col-12"><div class="card"><div class="sp-empty"><i class="bi bi-box-seam"></i>No products match these filters.</div></div></div>'
    } catch (err) {
        if (id !== requestId) return
        grid.innerHTML = '<div class="col-12"><div class="card"><div class="card-body" id="inv-error"></div></div></div>'
        showError($('#inv-error'), err, load)
    }
}

$('#inv-search').addEventListener('input', debounce((e) => { state.search = e.target.value; load() }, 250))
$('#inv-category').addEventListener('change', (e) => { state.category = e.target.value; load() })
$('#inv-stock').addEventListener('change', (e) => { state.stock = e.target.value; load() })

const radio = document.querySelector(`#inv-stock input[value="${state.stock}"]`)
if (radio) radio.checked = true
$('#inv-subtitle').textContent = `Stock levels against reorder points · Source: ${sourceLabel(api.config)}`
load()
