#!/usr/bin/env node
/**
 * Zero-dependency mock REST API for the ShopPulse dashboard.
 * Serves the endpoints described in the README from src/assets/static/data/data.json,
 * using the exact same query logic the browser uses in local mode.
 *
 *   npm run mock-api                # http://localhost:4000
 *   PORT=5000 DELAY=600 npm run mock-api
 *
 * Then open the dashboard with ?api=http://localhost:4000
 * Writes (PATCH) are kept in memory only; restart the server to reset.
 */
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as Q from '../src/assets/static/js/shoppulse/core/queries.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.env.PORT) || 4000
const DELAY = Number(process.env.DELAY) || 250
const db = JSON.parse(readFileSync(resolve(__dirname, '../src/assets/static/data/data.json'), 'utf8'))

const send = (res, status, payload) => {
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, PATCH, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type'
    })
    res.end(status === 204 ? undefined : JSON.stringify(payload))
}

const readBody = (req) => new Promise((ok, fail) => {
    let raw = ''
    req.on('data', (c) => { raw += c; if (raw.length > 1e5) req.destroy() })
    req.on('end', () => { try { ok(raw ? JSON.parse(raw) : {}) } catch { fail(new Error('Invalid JSON body')) } })
})

const routes = [
    ['GET', /^\/api\/summary$/, () => [200, Q.getSummary(db)]],
    ['GET', /^\/api\/sales$/, (_, q) => [200, { data: Q.getSalesSeries(db, q.months) }]],
    ['GET', /^\/api\/products$/, (_, q) => [200, Q.queryProducts(db, q)]],
    ['GET', /^\/api\/orders$/, (_, q) => [200, Q.queryOrders(db, q)]],
    ['GET', /^\/api\/orders\/([\w-]+)$/, ([id]) => {
        const order = Q.getOrder(db, id)
        return order ? [200, { data: order }] : [404, { error: 'Order not found' }]
    }],
    ['PATCH', /^\/api\/orders\/([\w-]+)$/, ([id], _, body) => {
        const r = Q.updateOrder(db, id, body)
        return r.error ? [r.status, { error: r.error }] : [200, r]
    }]
]

createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`)
    if (req.method === 'OPTIONS') return send(res, 204)
    const route = routes.find(([m, re]) => m === req.method && re.test(url.pathname))
    if (!route) return send(res, 404, { error: `No route for ${req.method} ${url.pathname}` })
    try {
        const params = url.pathname.match(route[1]).slice(1)
        const body = req.method === 'PATCH' ? await readBody(req) : undefined
        await new Promise((r) => setTimeout(r, DELAY))
        const [status, payload] = route[2](params, Object.fromEntries(url.searchParams), body)
        send(res, status, payload)
        console.log(`${req.method} ${url.pathname}${url.search} → ${status}`)
    } catch (err) {
        send(res, 400, { error: err.message })
    }
}).listen(PORT, () => {
    console.log(`ShopPulse mock API on http://localhost:${PORT}/api  (latency ${DELAY}ms)`)
})
