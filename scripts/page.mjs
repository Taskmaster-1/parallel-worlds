// Clicks through the built page in a real browser. Run `npm run build` first.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'

const server = await preview({ preview: { port: 0 }, logLevel: 'error' })
const url = `http://localhost:${server.httpServer.address().port}/`
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: process.platform === 'darwin' ? ['--use-angle=metal'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})
const wide = { width: 1000, height: 640 }

async function open(path, viewport = wide) {
  const page = await browser.newPage({ viewport })
  page.errors = []
  page.on('pageerror', (e) => page.errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') page.errors.push(m.text()) })
  await page.goto(url + path)
  await page.waitForFunction(() => window.pw, null, { timeout: 30000 })
  await page.evaluate(() => pw.pause())
  return page
}
const at = async (page, time) => {
  await page.evaluate((t) => { pw.time = t }, time)
  await page.waitForFunction((t) => document.getElementById('scrub').value === String(t), time, { timeout: 30000 })
}
const lives = (page) => page.locator('#lives').innerText().then(Number)

const checks = {
  async 'a shared link shows the same two futures'() {
    const page = await open('?test#2-982-1-210')
    await at(page, 10080)
    assert.equal(await lives(page), 278)
    await at(page, 900)
    assert.equal(await lives(page), 0, 'before the choice there is only one world')
    assert.equal(await page.locator('#tag-b').isVisible(), false)
    return page
  },
  async 'shutting a bridge by clicking it splits the world'() {
    const page = await open('?test')
    await at(page, 980)
    await page.getByText('Change something yourself').click()
    await page.getByRole('button', { name: 'Shut a bridge' }).click()
    // The camera may still be turning, so aim again until the click lands.
    for (let i = 0; i < 8 && !(await page.locator('#lives').count()); i++) {
      const p = await page.evaluate(() => pw.stage.project(17 * 36 + 19))
      await page.mouse.click(p.x, p.y)
      await page.waitForTimeout(150)
    }
    await page.getByRole('heading', { name: 'The Dockside Street bridge was shut.' }).waitFor()
    await page.evaluate(() => pw.pause())
    await at(page, 5000)
    assert.ok((await lives(page)) > 0)
    await page.getByRole('button', { name: 'Start over' }).click()
    await page.getByRole('heading', { name: 'Parallel Worlds' }).waitFor()
    return page
  },
  async 'following someone shows both of their lives and how the flu reached them'() {
    const page = await open('?test#2-982-1-210')
    await at(page, 10080)
    await page.locator('[data-person]').first().click()
    await page.getByRole('heading', { name: 'How the flu reached them' }).waitFor()
    assert.equal(await page.locator('.life tbody tr').count(), 6)
    await page.getByRole('button', { name: 'See the original' }).click()
    await page.getByRole('button', { name: 'See the changed' }).waitFor()
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Start over' }).waitFor()
    return page
  },
  async 'a rescue scores one change and keeps the best try'() {
    const page = await open('?test&rescue=2026-12-25')
    const before = Number(/(\d+) of the 420/.exec(await page.locator('#panel').innerText())[1])
    assert.ok(before >= 150, `a rescue needs an outbreak, got ${before}`)
    await page.evaluate(() => pw.change({ kind: 3, target: 17 * 36 + 19, amount: 0 }))
    await page.getByText(`${before} would have caught it.`).waitFor()
    await page.getByRole('button', { name: 'Try again' }).click()
    await page.getByText('after 1 try.').waitFor()
    // Stop the clock first, or a slow machine is past 08:20 before it can look.
    await page.evaluate(() => { pw.pause(); const s = document.getElementById('scrub'); s.value = 0; s.dispatchEvent(new Event('input')) })
    await page.waitForFunction(() => document.getElementById('clock').textContent === '08:20')
    return page
  },
  async 'saving a video hides the panels, and stopping brings them back'() {
    const page = await open('?test#2-982-1-210')
    await page.getByRole('button', { name: 'Save video' }).click()
    await page.getByRole('button', { name: 'Stop recording' }).waitFor()
    assert.equal(await page.locator('#panel').isVisible(), false)
    await page.getByRole('button', { name: 'Stop recording' }).click()
    await page.getByRole('button', { name: 'Save video' }).waitFor()
    return page
  },
  async 'dragging selects no text and changes nothing, and nor does clicking a building'() {
    const page = await open('?test')
    await at(page, 720 * 2 + 30) // The middle of the night, so everyone is indoors.
    const before = await page.locator('#panel').innerText()
    await page.mouse.move(60, 60)
    await page.mouse.down()
    await page.mouse.move(800, 300, { steps: 5 })
    await page.mouse.up()
    for (const [x, y] of [[600, 250], [700, 300], [760, 340]]) await page.mouse.click(x, y)
    assert.equal(await page.evaluate(() => getSelection().toString()), '')
    assert.equal(await page.locator('#panel').innerText(), before)
    return page
  },
  async 'the tour can be played by clicking only what it lights up'() {
    for (const size of [wide, { width: 390, height: 844 }]) {
      const page = await open('?test&tour', size)
      const says = (text) => page.locator('#coach p').filter({ hasText: text }).waitFor({ timeout: 30000 })
      // The camera may still be flying in, so aim again until the click lands.
      const clickLit = async () => {
        const step = await page.locator('#coach small').innerText()
        for (let i = 0; i < 8; i++) {
          await page.waitForTimeout(300)
          const r = await page.locator('#ring').boundingBox()
          const card = await page.locator('#coach').boundingBox()
          assert.ok(card.x >= 0 && card.y >= 0 && card.x + card.width <= size.width && card.y + card.height <= size.height, 'the card stays on screen')
          await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2)
          const moved = await page.waitForFunction((old) => document.querySelector('#coach small').textContent !== old, step, { timeout: 5000 }).catch(() => null)
          if (moved) return
        }
        assert.fail(`clicking the lit thing did nothing on step ${step}`)
      }
      await says('walking to work')
      await page.mouse.click(size.width / 2, size.height - 20) // Anything else does nothing.
      await says('walking to work')
      await clickLit()
      await says('Hold up 10 min')
      await clickLit()
      await says('two cities')
      await clickLit()
      await says('Watch this number')
      await page.getByRole('button', { name: 'Skip to the end' }).click()
      await says('278 lives changed')
      await clickLit()
      await says('side by side')
      await page.getByRole('button', { name: 'Next', exact: true }).click()
      await says('Your turn')
      await page.getByRole('button', { name: 'Start playing' }).click()
      assert.equal(await page.locator('#coach').count(), 0)
      assert.equal(await page.locator('#find').isVisible(), true)
      assert.deepEqual(page.errors, [])
      if (size === wide) await page.close()
      else return page
    }
  },
  async 'the search finds a butterfly'() {
    const page = await open('?test')
    await at(page, 982)
    await page.getByRole('button', { name: /Find who matters most/ }).click()
    await page.getByRole('heading', { name: 'was held up for ten minutes.' }).waitFor({ timeout: 90000 })
    assert.match(await page.locator('#note').innerText(), /of the 420 people/)
    return page
  },
  async 'a phone shows everything without overflowing'() {
    const page = await open('?test#2-982-1-210', { width: 390, height: 844 })
    const fits = await page.evaluate(() => {
      const f = document.querySelector('footer').getBoundingClientRect()
      return [...document.querySelectorAll('footer button, #scrub')].every((e) => {
        const r = e.getBoundingClientRect()
        return r.top >= f.top && r.bottom <= f.bottom && r.right <= innerWidth && r.left >= 0
      }) && document.documentElement.scrollWidth <= innerWidth
    })
    assert.ok(fits, 'the timeline controls must stay inside the footer')
    return page
  },
}
let failed = 0
for (const [name, check] of Object.entries(checks)) {
  try {
    const page = await check()
    assert.deepEqual(page.errors, [])
    await page.close()
    console.log(`ok: ${name}`)
  } catch (e) {
    failed++
    console.error(`FAILED: ${name}\n${e.stack}`)
    // A page left open keeps drawing, and starves the checks after it.
    for (const context of browser.contexts()) await context.close()
  }
}
await browser.close()
await server.close()
process.exit(failed ? 1 : 0)
