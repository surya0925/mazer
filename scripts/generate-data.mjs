#!/usr/bin/env node
/**
 * Generates src/assets/static/data/data.json — the sample dataset that drives
 * the ShopPulse dashboard. The PRNG is seeded, so the output is reproducible:
 *
 *   node scripts/generate-data.mjs            # writes the file
 *   node scripts/generate-data.mjs --seed 7   # different but still deterministic data
 */
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const OUT = resolve(__dirname, '../src/assets/static/data/data.json')

const seedArg = process.argv.indexOf('--seed')
let seed = seedArg > -1 ? Number(process.argv[seedArg + 1]) : 2026

// mulberry32 — tiny deterministic PRNG
const rand = () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const int = (min, max) => Math.floor(rand() * (max - min + 1)) + min
const pick = (arr) => arr[Math.floor(rand() * arr.length)]
const weighted = (pairs) => {
    const total = pairs.reduce((s, [, w]) => s + w, 0)
    let r = rand() * total
    for (const [v, w] of pairs) { if ((r -= w) <= 0) return v }
    return pairs[pairs.length - 1][0]
}

const AS_OF = new Date('2026-12-10T18:00:00+05:30')

const products = [
    ['Aurora Wireless Earbuds', 'Audio', 3499],
    ['Nimbus Smartwatch S2', 'Wearables', 8999],
    ['Pulse Fitness Band', 'Wearables', 2499],
    ['Volt 20K Power Bank', 'Accessories', 1899],
    ['Echo Mini Speaker', 'Audio', 2799],
    ['Arc Mechanical Keyboard', 'Computing', 5499],
    ['Glide Wireless Mouse', 'Computing', 1299],
    ['Lumen 4K Webcam', 'Computing', 6499],
    ['Halo ANC Headphones', 'Audio', 11999],
    ['Snap USB-C Hub 7-in-1', 'Accessories', 2299],
    ['Orbit Phone Stand', 'Accessories', 699],
    ['Drift Smart Ring', 'Wearables', 14999]
].map(([name, category, price], i) => {
    const reorderLevel = pick([15, 20, 25, 30])
    // A few items are deliberately low/out of stock so the alerts widget has data.
    const stock = [2, 7].includes(i) ? int(3, reorderLevel - 4) : i === 10 ? 0 : int(reorderLevel + 5, 260)
    return {
        id: `P-${String(101 + i)}`,
        sku: `SP-${category.slice(0, 3).toUpperCase()}-${String(1000 + i * 37)}`,
        name, category, price, stock, reorderLevel,
        rating: Math.round((3.6 + rand() * 1.4) * 10) / 10
    }
})

const firstNames = ['Aarav', 'Diya', 'Kabir', 'Ananya', 'Vihaan', 'Isha', 'Rohan', 'Meera', 'Arjun', 'Sara',
    'Kunal', 'Priya', 'Neha', 'Aditya', 'Riya', 'Farhan', 'Tara', 'Dev', 'Zoya', 'Nikhil', 'Anika', 'Yash',
    'Sneha', 'Rahul', 'Kavya', 'Imran', 'Pooja', 'Siddharth', 'Lavanya', 'Om']
const lastNames = ['Sharma', 'Iyer', 'Reddy', 'Khan', 'Patel', 'Nair', 'Gupta', 'Das', 'Menon', 'Singh',
    'Bose', 'Kulkarni', 'Joshi', 'Rao', 'Verma', 'Chopra']
const cities = [['Bengaluru', 'KA'], ['Mumbai', 'MH'], ['Hyderabad', 'TS'], ['Chennai', 'TN'], ['Delhi', 'DL'],
    ['Pune', 'MH'], ['Kolkata', 'WB'], ['Ahmedabad', 'GJ'], ['Jaipur', 'RJ'], ['Kochi', 'KL']]

const customers = Array.from({ length: 30 }, (_, i) => {
    const first = firstNames[i]
    const last = pick(lastNames)
    const [city, state] = pick(cities)
    const joined = new Date(AS_OF)
    // A handful of recent sign-ups so the "new customers" KPI has a month-to-date value.
    joined.setDate(joined.getDate() - (i < 5 ? int(0, 8) : i < 9 ? int(30, 38) : int(45, 700)))
    return {
        id: `C-${String(2001 + i)}`,
        name: `${first} ${last}`,
        email: `${first}.${last}${int(1, 99)}@example.com`.toLowerCase(),
        city, state,
        joined: joined.toISOString().slice(0, 10),
        tier: weighted([['Standard', 6], ['Gold', 3], ['Platinum', 1]])
    }
})

const channels = ['Website', 'Mobile App', 'Marketplace', 'Retail POS']
const payments = ['Card', 'UPI', 'Cash on Delivery', 'Net Banking']

const orders = Array.from({ length: 140 }, (_, i) => {
    const placed = new Date(AS_OF)
    // Bias toward recent days so "recent orders" looks alive.
    placed.setMinutes(placed.getMinutes() - Math.floor(Math.pow(rand(), 1.6) * 60 * 24 * 60))
    const ageDays = (AS_OF - placed) / 86_400_000
    const status = ageDays < 1.5
        ? weighted([['Pending', 5], ['Processing', 4], ['Cancelled', 1]])
        : ageDays < 5
            ? weighted([['Processing', 3], ['Shipped', 5], ['Delivered', 2], ['Cancelled', 1]])
            : weighted([['Delivered', 12], ['Shipped', 1], ['Cancelled', 1], ['Refunded', 1]])

    const lineCount = weighted([[1, 6], [2, 3], [3, 1]])
    const chosen = new Set()
    while (chosen.size < lineCount) chosen.add(pick(products))
    const items = [...chosen].map((p) => ({ productId: p.id, qty: weighted([[1, 8], [2, 2], [3, 1]]), price: p.price }))
    const subtotal = items.reduce((s, it) => s + it.qty * it.price, 0)
    const shipping = subtotal >= 1999 ? 0 : 99
    const discount = rand() < 0.25 ? Math.round(subtotal * pick([0.05, 0.1, 0.15])) : 0

    return {
        id: `SP-${10420 + 140 - i}`,
        customerId: pick(customers).id,
        placedAt: placed.toISOString(),
        status,
        channel: weighted(channels.map((c, k) => [c, [5, 4, 3, 1][k]])),
        payment: pick(payments),
        items, subtotal, shipping, discount,
        total: subtotal + shipping - discount
    }
}).sort((a, b) => b.placedAt.localeCompare(a.placedAt))

// Monthly history (Jan–Dec 2026). December is month-to-date as of AS_OF.
const salesHistory = Array.from({ length: 12 }, (_, m) => {
    const seasonal = 1 + 0.35 * Math.sin(((m - 2) / 12) * Math.PI * 2) * -1 + (m >= 9 ? 0.25 : 0)
    const growth = 1 + m * 0.045
    const mtd = m === 11 ? AS_OF.getDate() / 31 : 1
    const ordersCount = Math.round(820 * seasonal * growth * (0.92 + rand() * 0.16) * mtd)
    const aov = int(3600, 4400)
    return {
        month: `2026-${String(m + 1).padStart(2, '0')}`,
        orders: ordersCount,
        revenue: ordersCount * aov,
        visitors: Math.round(ordersCount * (34 + rand() * 8)),
        refunds: Math.round(ordersCount * (0.015 + rand() * 0.02))
    }
})

const data = {
    meta: {
        store: 'ShopPulse Electronics',
        currency: 'INR',
        locale: 'en-IN',
        asOf: AS_OF.toISOString(),
        monthlyRevenueTarget: 7_500_000,
        version: 1
    },
    salesHistory,
    products,
    customers,
    orders
}

mkdirSync(dirname(OUT), { recursive: true })
writeFileSync(OUT, JSON.stringify(data, null, 2) + '\n')
console.log(`Wrote ${OUT} — ${orders.length} orders, ${customers.length} customers, ${products.length} products`)
