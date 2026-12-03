import { describe, it, expect } from 'vitest'
import { parseSmsOrUpiText } from '../smsParser'
import { parseReceiptText } from '../../features/transactions/services/ocrService'

describe('SMS & UPI Transaction Parser', () => {
  it('parses HDFC Bank debit SMS with merchant and masked account', () => {
    const sms =
      'Amt Sent Rs.450.50 From HDFC Bank A/C *1234 To Swiggy On 03-12-26 Ref 612345678901'
    const res = parseSmsOrUpiText(sms)

    expect(res.type).toBe('expense')
    expect(res.amountMinor).toBe(45050)
    expect(res.amountDecimal).toBe('450.50')
    expect(res.accountLast4).toBe('1234')
    expect(res.payee).toBe('Swiggy')
    expect(res.occurredOn).toBe('2026-12-03')
    expect(res.providerHint?.toUpperCase()).toBe('HDFC')
  })

  it('parses SBI / ICICI credit SMS as income', () => {
    const sms =
      'Dear Customer, your Acct XX5678 is credited with INR 50,000.00 on 01-Dec-26 from Acme Corp.'
    const res = parseSmsOrUpiText(sms)

    expect(res.type).toBe('income')
    expect(res.amountMinor).toBe(5_000_000)
    expect(res.accountLast4).toBe('5678')
    expect(res.occurredOn).toBe('2026-12-01')
    expect(res.payee).toBe('Acme Corp')
  })

  it('parses PhonePe / GPay / Paytm UPI copy text', () => {
    const upi = 'Paid ₹1,250.00 to Zomato via PhonePe on 2026-11-28'
    const res = parseSmsOrUpiText(upi)

    expect(res.type).toBe('expense')
    expect(res.amountMinor).toBe(125_000)
    expect(res.payee).toBe('Zomato')
    expect(res.occurredOn).toBe('2026-11-28')
    expect(res.providerHint).toBe('PhonePe')
  })

  it('parses Axis Bank card spend alert with VPA payee', () => {
    const sms =
      'INR 320.00 debited from Axis Bank Card ending 9876 to VPA chaiwala@okaxis on 15/10/2026'
    const res = parseSmsOrUpiText(sms)

    expect(res.type).toBe('expense')
    expect(res.amountMinor).toBe(32_000)
    expect(res.accountLast4).toBe('9876')
    expect(res.payee).toBe('chaiwala@okaxis')
    expect(res.occurredOn).toBe('2026-10-15')
  })

  it('handles unrecognized or empty text gracefully', () => {
    const res = parseSmsOrUpiText('Hello friend, call me later')
    expect(res.amountMinor).toBeNull()
    expect(res.payee).toBeNull()
    expect(res.accountLast4).toBeNull()
    expect(res.occurredOn).toBeNull()
  })

  it('extracts total amount, merchant, and date from receipt text', () => {
    const receipt = [
      'FRESH MART SUPERMARKET',
      'Tax Invoice #4421',
      'Date: 02/12/2026',
      'Apples 120.00',
      'Soap 85.50',
      'Grand Total Rs. 205.50',
    ].join('\n')

    const parsed = parseReceiptText(receipt)
    expect(parsed.payee).toBe('FRESH MART SUPERMARKET')
    expect(parsed.occurredOn).toBe('2026-12-02')
    expect(parsed.amountDecimal).toBe('205.50')
  })
})
