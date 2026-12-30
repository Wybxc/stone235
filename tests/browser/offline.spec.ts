import { test, expect } from '@playwright/test'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
const endgame: number[] = JSON.parse(readFileSync('tests/fixtures/endgame.json', 'utf8'))

test.beforeEach(async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  await page.goto(process.env.STONE_URL || pathToFileURL('dist/index.html').href)
  await expect(page.locator('#local')).toBeVisible()
  await expect(page.locator('#board')).toBeHidden()
  expect(errors).toEqual([])
})

test('search survives offline startup, cancellation and replay', async ({ page }) => {
  await page.locator('#local').click()
  await page.locator('#settings button').click()
  const board = page.locator('#board')
  await board.click()
  await page.locator('#undo').click()
  await expect(page.locator('#count')).toHaveText('第 1 手')
  await board.click()
  await page.locator('#review').click()
  await page.keyboard.press('Home')
  await expect(page.locator('#progress')).toHaveValue('0')
  await page.keyboard.press('Escape')
  await expect(page.locator('#count')).toHaveText('第 3 手', { timeout: 60000 })
  await page.locator('#undo').click()
  await expect(page.locator('#count')).toHaveText('第 1 手')
})

test('play to a forced outcome, finish, replay and undo', async ({ page }) => {
  await page.locator('#local').click()
  await page.locator('input[name=white][value=human]').check()
  await page.locator('#settings button').click()
  const board = page.locator('#board')
  const box = (await board.boundingBox())!
  for (const i of endgame) {
    await page.mouse.click(
      box.x + (((i % 11) + 1) * box.width) / 12,
      box.y + ((Math.floor(i / 11) + 1) * box.height) / 12,
    )
  }
  await expect(page.locator('.row strong')).toHaveText(['13', '11'])
  await page.locator('#homeButton').click()
  await page.locator('#continueLocal').click()
  await expect(page.locator('.row strong')).toHaveText(['13', '11'])
  await page.locator('#finish').click()
  await expect(page.locator('#turn')).toHaveText('白方胜', { timeout: 10000 })
  await page.locator('#review').click()
  await expect(page.locator('#progress')).toHaveValue('127')
  await page.locator('#first').click()
  await expect(page.locator('.row strong')).toHaveText(['0', '1'])
  await page.locator('#returnGame').click()
  await page.locator('#undo').click()
  await expect(page.locator('#finish')).toBeVisible()
})
