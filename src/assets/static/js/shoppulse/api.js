/**
 * ShopPulse API client.
 *
 * Two interchangeable data sources behind one async interface:
 *
 *  - "local"  (default) — fetches assets/static/data/data.json once and answers
 *             every call in the browser using core/queries.js, with a small
 *             artificial delay so loading states are exercised. Status updates
 *             are persisted to localStorage so they survive a reload.
 *  - "remote" — calls real HTTP endpoints at `baseUrl` (see README, "API
 *             contract"). `npm run mock-api` starts a server that implements
 *             them from the same data.json.
 *
 * Choosing the source (first match wins):
 *   1. URL query:  ?api=http://localhost:4000   (or ?api=local)
 *   2. window.SHOPPULSE_CONFIG = { apiBaseUrl: '…' } set before this module loads
 *   3. local mode
 */
import * as Q from './core/queries.js'

const STORAGE_KEY = 'shoppulse:order-overrides'
const DATA_URL = 'assets/static/data/data.json'

export class ApiError extends Error {
    constructor(message, status = 0) {
        super(message)
        this.name = 'ApiError'
        this.status = status
    }
}

const resolveConfig = () => {
    const fromQuery = new URLSearchParams(location.search).get('api')
    const fromWindow = window.SHOPPULSE_CONFIG?.apiBaseUrl
    const base = fromQuery ?? fromWindow ?? 'local'
    return base === 'local' || base === ''
        ? { mode: 'local', baseUrl: '', latency: window.SHOPPULSE_CONFIG?.latency ?? 300 }
        : { mode: 'remote', baseUrl: base.replace(/\/$/, ''), latency: 0 }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const storage = {
    read() {
        try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? {} } catch { return {} }
    },
    write(value) {
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(value)) } catch { /* storage unavailable: keep in memory only */ }
    },
    clear() {
        try { localStorage.removeItem(STORAGE_KEY) } catch { /* ignore */ }
    }
}

class LocalSource {
    #db = null
    #loading = null

    constructor(latency) { this.latency = latency }

    async #load() {
        if (this.#db) return this.#db
        this.#loading ??= fetch(DATA_URL, { cache: 'no-cache' })
            .then((res) => {
                if (!res.ok) throw new ApiError(`Could not load ${DATA_URL} (${res.status})`, res.status)
                return res.json()
            })
            .then((db) => {
                // Re-apply edits made in earlier sessions.
                const overrides = storage.read()
                for (const o of db.orders) if (overrides[o.id]) Object.assign(o, overrides[o.id])
                this.#db = db
                return db
            })
            .catch((err) => {
                this.#loading = null // allow a retry
                throw err instanceof ApiError ? err : new ApiError(err.message)
            })
        return this.#loading
    }

    async request(method, path, { query = {}, body } = {}) {
        const db = await this.#load()
        await sleep(this.latency)
        const [, resource, id] = path.split('/') // "/orders/SP-1" → ['', 'orders', 'SP-1']

        if (method === 'GET' && resource === 'summary') return Q.getSummary(db)
        if (method === 'GET' && resource === 'sales') return { data: Q.getSalesSeries(db, query.months) }
        if (method === 'GET' && resource === 'products') return Q.queryProducts(db, query)
        if (method === 'GET' && resource === 'orders' && !id) return Q.queryOrders(db, query)
        if (method === 'GET' && resource === 'orders') {
            const order = Q.getOrder(db, id)
            if (!order) throw new ApiError('Order not found', 404)
            return { data: order }
        }
        if (method === 'PATCH' && resource === 'orders' && id) {
            const result = Q.updateOrder(db, id, body)
            if (result.error) throw new ApiError(result.error, result.status)
            const overrides = storage.read()
            overrides[id] = { ...overrides[id], ...body }
            storage.write(overrides)
            return result
        }
        throw new ApiError(`No local handler for ${method} ${path}`, 404)
    }

    reset() {
        storage.clear()
        this.#db = null
        this.#loading = null
    }
}

class RemoteSource {
    constructor(baseUrl) { this.baseUrl = baseUrl }

    async request(method, path, { query = {}, body } = {}) {
        const qs = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== '' && v != null)).toString()
        const url = `${this.baseUrl}/api${path}${qs ? `?${qs}` : ''}`
        let res
        try {
            res = await fetch(url, {
                method,
                headers: body ? { 'Content-Type': 'application/json' } : undefined,
                body: body ? JSON.stringify(body) : undefined
            })
        } catch {
            throw new ApiError(`Network error — is the API running at ${this.baseUrl}?`)
        }
        const payload = await res.json().catch(() => ({}))
        if (!res.ok) throw new ApiError(payload.error ?? `Request failed (${res.status})`, res.status)
        return payload
    }

    reset() { /* nothing cached client-side */ }
}

const config = resolveConfig()
const source = config.mode === 'local' ? new LocalSource(config.latency) : new RemoteSource(config.baseUrl)

export const api = {
    config,
    getSummary: () => source.request('GET', '/summary'),
    getSales: (months = 12) => source.request('GET', '/sales', { query: { months } }),
    getOrders: (query = {}) => source.request('GET', '/orders', { query }),
    getOrder: (id) => source.request('GET', `/orders/${encodeURIComponent(id)}`),
    updateOrderStatus: (id, status) => source.request('PATCH', `/orders/${encodeURIComponent(id)}`, { body: { status } }),
    getProducts: (query = {}) => source.request('GET', '/products', { query }),
    /** Local mode only: forget saved edits and reload data.json. */
    reset: () => source.reset()
}

export { ORDER_STATUSES } from './core/queries.js'
