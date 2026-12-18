import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkEnquiry, indianMobile, isTopicMessage, showPhone, topicMessage } from '../lib/enquiry.ts'

test('reads Indian mobile numbers written in different ways', () => {
  assert.equal(indianMobile('98765 43210'), '9876543210')
  assert.equal(indianMobile('+91 98765-43210'), '9876543210')
  assert.equal(indianMobile('919876543210'), '9876543210')
  assert.equal(indianMobile('09876543210'), '9876543210')
  assert.equal(indianMobile('62843-11610'), '6284311610')
  assert.equal(indianMobile('12345 67890'), null, 'Indian mobiles start with 6, 7, 8 or 9')
  assert.equal(indianMobile('98765'), null)
  assert.equal(indianMobile(''), null)
})

test('a good enquiry comes back clean', () => {
  const r = checkEnquiry({ name: '  Asha   Rani ', phone: '+91 81467 86773', email: ' Asha@Example.com ', message: 'Canada study visa\n\n\n\nplease call' })
  assert.deepEqual(r, {
    ok: true,
    enquiry: { name: 'Asha Rani', phone: '8146786773', email: 'asha@example.com', message: 'Canada study visa\n\nplease call' },
  })
})

test('email and message are optional', () => {
  const r = checkEnquiry({ name: 'Ravi', phone: '9876543210' })
  assert.equal(r.ok, true)
})

test('says which box is wrong, in plain words', () => {
  const field = (input: Parameters<typeof checkEnquiry>[0]) => {
    const r = checkEnquiry(input)
    return r.ok ? null : r.problem.field
  }
  assert.equal(field({ name: 'A', phone: '9876543210' }), 'name')
  assert.equal(field({ name: 'Ravi', phone: '12345' }), 'phone')
  assert.equal(field({ name: 'Ravi', phone: '9876543210', email: 'ravi@' }), 'email')
  assert.equal(field({ name: 'Ravi', phone: '9876543210', message: 'x'.repeat(1001) }), 'message')
  assert.equal(field({ name: 42, phone: null }), 'name', 'wrong types are treated as empty')
})

test('a link fills the message only when the box is empty or holds another link text', () => {
  assert.equal(topicMessage('IELTS'), 'I would like to join IELTS coaching.')
  assert.equal(topicMessage('nowhere'), null)
  assert.equal(topicMessage(null), null)
  assert.equal(isTopicMessage(''), true)
  assert.equal(isTopicMessage('I would like help with a work visa.'), true)
  assert.equal(isTopicMessage('My own words'), false)
})

test('shows a number the Indian way', () => {
  assert.equal(showPhone('6284311610'), '+91 62843 11610')
})
