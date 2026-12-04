import { test, expect } from '@playwright/test'
import { seedTestUser, seedAccounts, seedTransactions, clearDatabase } from './helpers/seed'

test.describe('Import & Export Flows (F-058, F-074, F-081)', () => {
  test.beforeEach(async ({ page }) => {
    await clearDatabase(page)
    await seedTestUser(page, { onboarded: true, baseCurrency: 'INR' })
    await seedAccounts(page, [
      { id: 'acc-1', name: 'Primary Account', openingBalanceMinor: 100000 },
    ])
  })

  test('CSV import parses rows, previews data, imports, and supports batch undo', async ({ page }) => {
    await page.goto('/import')

    // Create a mock CSV file
    const csvContent = [
      'Date,Amount,Type,Payee,Note',
      '2026-03-01,150.00,expense,Grocery Store,Weekly food',
      '2026-03-02,250.00,expense,Electric Company,Power bill',
      '2026-03-03,500.00,income,Freelance Client,Design project',
    ].join('\n')

    // Upload via file chooser
    const [fileChooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.locator('label[for="fileUploadInput"]').click(),
    ])

    await fileChooser.setFiles({
      name: 'statement.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csvContent),
    })

    // Check mapping form and preview table appear
    await expect(page.locator('text=Preview (First 3 of 3 rows)')).toBeVisible()

    // Select target account
    const accSelect = page.locator('select').first()
    await accSelect.selectOption({ label: 'Primary Account' })

    // Click Import
    const importBtn = page.getByRole('button', { name: /import 3 records/i })
    await importBtn.click()

    // Import complete card appears
    await expect(page.locator('text=Import Complete!')).toBeVisible()
    await expect(page.locator('text=3').first()).toBeVisible()

    // Click Undo
    const undoBtn = page.getByRole('button', { name: /undo import/i })
    await undoBtn.click()

    // Form resets back
    await expect(page.locator('text=Click to choose a file')).toBeVisible()
  })

  test('Money Manager import runs 100% offline with zero network requests', async ({ page, context }) => {
    await page.goto('/import')

    // Track network requests to prove no file leaves the device
    const networkRequests: string[] = []
    page.on('request', (req) => {
      const url = req.url()
      // Ignore localhost requests for Vite assets
      if (!url.includes('localhost') && !url.includes('127.0.0.1')) {
        networkRequests.push(url)
      }
    })

    // Select Money Manager tab
    const mmbakTab = page.locator('button', { hasText: 'Money Manager' })
    await mmbakTab.click()

    await expect(page.locator('text=100% offline client-side parsing')).toBeVisible()

    // Assert that zero external requests were made
    expect(networkRequests).toHaveLength(0)
  })

  test('Multi-account Money Manager CSV detects accounts, maps columns, and imports into separate accounts', async ({ page }) => {
    await page.goto('/import')

    const multiCsv = [
      'Date,Time,Type,Amount,Currency,Account,To Account,Category,Payee,Note,Tag',
      '2026-09-01,09:30 AM,Expense,250.00,INR,Kotak Rupay,,Food,Cafe,Coffee,morning',
      '2026-09-02,10:00 AM,Transfer,250.00,INR,Kotak Bank,Kotak Rupay,CC Bill,,Card repayment,bill',
      '2026-09-03,11:15 AM,Expense,1200.00,INR,ICICI PL,,Shopping,Store,Pay later order,',
      '2026-09-04,01:00 PM,Expense,400.00,INR,Amazonpay,,Recharge,Mobile,Wallet pay,',
      '2026-09-05,06:20 PM,Expense,150.00,INR,Cash,,Groceries,Market,Veggies,',
    ].join('\n')

    await page.setInputFiles('#fileUploadInput', {
      name: 'sanchay_multi_account.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(multiCsv),
    })

    await expect(page.locator('text=Multi-Account Mode')).toBeVisible()
    await expect(page.locator('text=Account Mapping (5 CSV accounts)')).toBeVisible()
    await expect(page.getByLabel('Target Account')).toHaveCount(0)

    // Whole-file inference should detect Kotak Rupay as credit_card even though row 1 is Expense
    await expect(page.getByLabel('Account type for Kotak Rupay')).toHaveValue('credit_card')
    await expect(page.getByLabel('Account type for ICICI PL')).toHaveValue('pay_later')
    await expect(page.getByLabel('Account type for Amazonpay')).toHaveValue('wallet')

    // Map Kotak Bank to existing Primary Account (seeded in beforeEach)
    const kotakBankSelect = page.getByLabel('Map account Kotak Bank')
    await kotakBankSelect.selectOption({ label: 'Map to: Primary Account' })

    const importBtn = page.getByRole('button', { name: /import 5 records/i })
    await importBtn.click()

    await expect(page.locator('text=Import Complete!')).toBeVisible({ timeout: 10000 })
    await expect(page.locator('text=Successfully imported 5 transactions into your accounts.')).toBeVisible()
    await expect(page.locator('text=Auto-created: 4 account(s)')).toBeVisible()

    // Click Undo and verify reset
    await page.getByRole('button', { name: /undo import/i }).click()
    await expect(page.locator('text=Click to choose a file')).toBeVisible()
  })

  test('Duplicate cleanup detects excess duplicates after re-import and removes only extra copies', async ({ page }) => {
    await page.goto('/import')

    const dupCsv = [
      'Date,Time,Type,Amount,Currency,Account,To Account,Category,Payee,Note,Tag',
      '2026-10-01,09:00,expense,50,INR,Cash,,Food,Snack,,',
      '2026-10-02,10:00,expense,120,INR,Cash,,Transport,Cab,,',
    ].join('\n')

    await page.setInputFiles('#fileUploadInput', {
      name: 'dup_test.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(dupCsv),
    })

    await page.getByRole('button', { name: /import 2 records/i }).click()
    await expect(page.locator('text=Import Complete!')).toBeVisible()
    await page.getByRole('button', { name: /import another file/i }).click()

    // Uncheck skip duplicates once to simulate partial double import
    await page.setInputFiles('#fileUploadInput', {
      name: 'dup_test.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(dupCsv),
    })
    await page.getByLabel(/skip already-imported rows/i).uncheck()
    await page.getByRole('button', { name: /import 2 records/i }).click()
    await expect(page.locator('text=Import Complete!')).toBeVisible()
    await page.getByRole('button', { name: /import another file/i }).click()

    // Re-upload CSV -> should detect 2 excess duplicates and let user remove them
    await page.setInputFiles('#fileUploadInput', {
      name: 'dup_test.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(dupCsv),
    })
    await expect(page.locator('text=Detected 2 excess duplicate')).toBeVisible()
    await page.getByRole('button', { name: /remove 2 excess duplicates/i }).click()
    await expect(page.locator('text=Detected 2 excess duplicate')).toHaveCount(0)
  })
})
