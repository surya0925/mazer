// Unit tests for the shared data layer: `npm test` (Node 18+, no dependencies).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as Q from '../src/assets/static/js/shoppulse/core/queries.js'

const load = () => JSON.parse(readFileSync(new URL('../src/assets/static/data/data.json', import.meta.url)))

test('summary has the shape the dashboard renders', () => {
    const s = Q.getSummary(load())
    assert.equal(s.kpis.length, 4)
    assert.ok(s.channels.length > 0 && s.topProducts.length <= 5)
    assert.equal(s.recentOrders.length, 6)
    assert.ok(s.recentOrders[0].customer?.name)
})

test('MTD KPIs compare against the pro-rated previous month', () => {
    const db = load()
    const [revenue] = Q.getKpis(db)
    const [prev, curr] = db.salesHistory.slice(-2)
    const ratio = new Date(db.meta.asOf).getDate() / 30 // November has 30 days
    const expected = ((curr.revenue - prev.revenue * ratio) / (prev.revenue * ratio)) * 100
    assert.ok(Math.abs(revenue.change - expected) < 1e-9)
})

test('orders: filter + search + sort + paginate', () => {
    const db = load()
    const r = Q.queryOrders(db, { status: 'Delivered', sort: 'total', dir: 'asc', pageSize: 5, page: 2 })
    assert.equal(r.page, 2)
    assert.equal(r.data.length, 5)
    assert.ok(r.data.every((o) => o.status === 'Delivered'))
    const all = Q.queryOrders(db, { status: 'Delivered', sort: 'total', dir: 'asc', pageSize: 100 }).data.map((o) => o.total)
    assert.deepEqual(all, [...all].sort((a, b) => a - b))
    const name = db.customers[0].name.split(' ')[0].toLowerCase()
    assert.ok(Q.queryOrders(db, { search: name, pageSize: 100 }).data.every((o) => JSON.stringify(o).toLowerCase().includes(name)))
})

test('out-of-range page is clamped', () => {
    const r = Q.queryOrders(load(), { page: 999, pageSize: 50 })
    assert.equal(r.page, r.pages)
})

test('status update validates input and mutates the order', () => {
    const db = load()
    const id = db.orders[0].id
    assert.equal(Q.updateOrder(db, id, { status: 'Nope' }).status, 422)
    assert.equal(Q.updateOrder(db, 'SP-0', { status: 'Shipped' }).status, 404)
    assert.equal(Q.updateOrder(db, id, { status: 'Shipped' }).data.status, 'Shipped')
    assert.equal(Q.getOrder(db, id).status, 'Shipped')
})

test('products: "low" includes out-of-stock items', () => {
    const r = Q.queryProducts(load(), { stock: 'low' })
    assert.ok(r.data.length > 0 && r.data.every((p) => p.stock <= p.reorderLevel))
    assert.ok(r.data.some((p) => p.stockState === 'out'))
})
