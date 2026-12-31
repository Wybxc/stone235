import { test, expect } from '@playwright/test'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
const endgame: number[] = JSON.parse(readFileSync('tests/fixtures/endgame.json', 'utf8'))

test.beforeEach(async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  await page.goto(process.env.STONE_URL || pathToFileURL('dist-offline/index.html').href)
  await expect(page.locator('#local')).toBeVisible()
  await expect(page.locator('#board')).toBeHidden()
  expect(errors).toEqual([])
})

test('search survives offline startup, cancellation and replay', async ({ page }) => {
  await page.locator('#local').click()
  await page.locator('#settings button').click()
  await expect(page.locator('#hint')).toBeEnabled()
  await page.click('#hint')
  await expect(page.locator('#hint')).toHaveAttribute('aria-pressed', 'true')
  const board = page.locator('#board')
  await board.click()
  await page.locator('#undo').click()
  await expect(page.locator('#count')).toHaveText('第 1 手')
  await board.click()
  await page.locator('#review').click()
  await expect(page.locator('#ownership')).toBeEnabled()
  await expect(page.locator('#suggestion')).toHaveText('AI F6')
  await expect(page.locator('#grade')).toBeEmpty()
  await page.keyboard.press('Home')
  await expect(page.locator('#suggestion')).toBeEmpty()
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
  await expect(page.locator('#hint')).toBeHidden()
  await expect(page.locator('#hint')).toBeDisabled()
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
  await page.click('#review')
  await expect(page.locator('#analysis')).toBeHidden()
  await page.click('#returnGame')
  await page.locator('#finish').click()
  await expect(page.locator('#turn')).toHaveText('白方胜', { timeout: 10000 })
  await page.locator('#review').click()
  await expect(page.locator('#progress')).toHaveValue('127')
  await expect(page.locator('#forecastLabel')).toHaveText('终局')
  const [black, white] = (await page.locator('.row strong').allTextContents()).map(Number)
  await expect(page.locator('#margin')).toHaveText('白 +' + (white - black))
  await page.click('#ownership')
  await expect(page.locator('#ownership')).toHaveAttribute('aria-checked', 'false')
  await page.click('#trend', { position: { x: 100, y: 28 } })
  await expect(page.locator('#forecastLabel')).toHaveText('预计分差')
  await page.locator('#first').click()
  await expect(page.locator('.row strong')).toHaveText(['0', '1'])
  await page.locator('#returnGame').click()
  await page.locator('#undo').click()
  await expect(page.locator('#finish')).toBeVisible()
})

test('two local computers keep independent difficulty levels across moves and undo', async ({
  page,
}) => {
  await page.locator('#local').click()
  const black = page.getByLabel('黑方电脑难度')
  const white = page.getByLabel('白方电脑难度')
  await expect(black).toBeHidden()
  await page.check('input[name=black][value=bot]')
  await expect(black.locator('option')).toHaveText(['入门', '普通', '高手', '宗师'])
  await expect(white.locator('option')).toHaveText(['入门', '普通', '高手', '宗师'])
  await expect(black).toHaveValue('2')
  await expect(white).toHaveValue('2')
  await black.selectOption('1')
  await white.selectOption('3')
  await page.click('#settings button')
  await expect(page.locator('#count')).toHaveText(/第 [456] 手/, { timeout: 15000 })
  await page.click('#undo')
  await expect(page.locator('#turn')).toHaveText('已暂停')
  await page.click('#homeButton')
  await page.click('#local')
  await expect(black).toHaveValue('1')
  await expect(white).toHaveValue('3')
})
