/**
 * Small, dependency-free UI helpers shared by the ShopPulse pages:
 * formatting (Intl), safe HTML escaping, status badges, loading/error states,
 * toasts and an ApexCharts theme that follows Mazer's dark-mode toggle.
 */

export const CHART_COLORS = ['#0b7a6e', '#6366f1', '#f59e0b', '#e5487a'] // mirrors $brand-chart-* in _brand.scss

let locale = 'en-IN'
let currency = 'INR'
/** Called once data.meta is known, so formatting follows the dataset. */
export const setLocale = (meta = {}) => {
    locale = meta.locale ?? locale
    currency = meta.currency ?? currency
}

const nf = (opts) => new Intl.NumberFormat(locale, opts)
export const fmt = {
    currency: (v, { compact = false } = {}) =>
        nf({ style: 'currency', currency, maximumFractionDigits: compact ? 1 : 0, notation: compact ? 'compact' : 'standard' }).format(v),
    number: (v, { compact = false } = {}) => nf({ notation: compact ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(v),
    percent: (v, digits = 1) => `${v > 0 ? '+' : ''}${v.toFixed(digits)}%`,
    date: (iso, opts = { day: 'numeric', month: 'short', year: 'numeric' }) => new Intl.DateTimeFormat(locale, opts).format(new Date(iso)),
    dateTime: (iso) => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(iso)),
    month: (yyyyMm) => new Intl.DateTimeFormat(locale, { month: 'short', year: '2-digit' }).format(new Date(`${yyyyMm}-01T00:00:00`)),
    /** "3 h ago" relative to a reference time (the dataset's asOf, not the real clock). */
    relative: (iso, refIso) => {
        const diff = (new Date(iso) - new Date(refIso)) / 1000
        const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: 'short' })
        const units = [['day', 86400], ['hour', 3600], ['minute', 60]]
        for (const [unit, secs] of units) if (Math.abs(diff) >= secs) return rtf.format(Math.round(diff / secs), unit)
        return 'just now'
    }
}

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c])

/**
 * Tagged template that HTML-escapes every interpolated value, so data from
 * data.json / the API can never inject markup. Its result is marked safe, so
 * nested html`` fragments (and arrays of them) are inserted as-is; raw() marks
 * a trusted string the same way.
 */
class SafeHtml extends String {}
export const raw = (s) => new SafeHtml(s)
const part = (v) => (v instanceof SafeHtml ? String(v) : esc(v))
export const html = (strings, ...values) =>
    new SafeHtml(strings.reduce((out, s, i) => {
        if (i >= values.length) return out + s
        const v = values[i]
        return out + s + (Array.isArray(v) ? v.map(part).join('') : part(v))
    }, ''))

export const initials = (name = '') => name.split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase()

const STATUS_STYLE = {
    Pending: ['warning', 'hourglass-split'],
    Processing: ['info', 'gear-fill'],
    Shipped: ['primary', 'truck'],
    Delivered: ['success', 'check-circle-fill'],
    Cancelled: ['secondary', 'x-circle-fill'],
    Refunded: ['danger', 'arrow-counterclockwise']
}
export const statusTone = (status) => STATUS_STYLE[status]?.[0] ?? 'secondary'
export const statusBadge = (status) => {
    const [tone, icon] = STATUS_STYLE[status] ?? ['secondary', 'circle']
    return raw(html`<span class="badge rounded-pill bg-${tone}-subtle text-${tone}-emphasis border border-${tone}-subtle"><i class="bi bi-${icon} me-1"></i>${status}</span>`)
}

export const CATEGORY_ICON = { Audio: 'headphones', Wearables: 'smartwatch', Accessories: 'plug-fill', Computing: 'laptop' }

export const debounce = (fn, ms = 250) => {
    let t
    return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms) }
}

/** Bootstrap placeholder lines, used while a request is in flight. */
export const skeleton = (lines = 3) =>
    `<div class="placeholder-glow" aria-hidden="true">${Array.from({ length: lines }, (_, i) =>
        `<span class="placeholder col-${[12, 9, 11, 7, 10][i % 5]} rounded mb-2"></span>`).join('')}</div>`

/** Replaces `el` with an error message and a retry button. */
export const showError = (el, err, onRetry) => {
    el.innerHTML = html`<div class="sp-empty" role="alert">
        <i class="bi bi-exclamation-octagon text-danger"></i>
        <p class="mb-2">${err?.message ?? 'Something went wrong.'}</p>
        <button type="button" class="btn btn-sm btn-outline-primary">Try again</button>
    </div>`
    el.querySelector('button').addEventListener('click', onRetry, { once: true })
}

/** Toast via Toastify when it is on the page, otherwise a console fallback. */
export const toast = (text, tone = 'success') => {
    if (!window.Toastify) return console.info(text)
    const bg = { success: '#0b7a6e', danger: '#dc3545', info: '#6366f1' }[tone] ?? '#0b7a6e'
    window.Toastify({ text, duration: 3000, gravity: 'top', position: 'right', close: true, style: { background: bg } }).showToast()
}

export const isDark = () => document.documentElement.getAttribute('data-bs-theme') === 'dark'

/** Base ApexCharts options that match the current light/dark theme. */
export const chartBase = () => ({
    chart: { fontFamily: 'Nunito, system-ui, sans-serif', background: 'transparent', toolbar: { show: false }, foreColor: isDark() ? '#a3acb9' : '#607080' },
    theme: { mode: isDark() ? 'dark' : 'light' },
    grid: { borderColor: isDark() ? '#2b2b40' : '#e6ecea', strokeDashArray: 4 },
    colors: CHART_COLORS,
    dataLabels: { enabled: false },
    legend: { fontWeight: 600 },
    tooltip: { theme: isDark() ? 'dark' : 'light' }
})

/** Calls `cb` whenever the dark-mode toggle flips the theme attribute. */
export const onThemeChange = (cb) => {
    new MutationObserver(() => cb()).observe(document.documentElement, { attributes: true, attributeFilter: ['data-bs-theme'] })
}

/** Text describing where data came from — shown in each page header. */
export const sourceLabel = (config) =>
    config.mode === 'local' ? 'Local JSON (data.json)' : `API · ${config.baseUrl}`
