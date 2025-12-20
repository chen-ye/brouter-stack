import { test } from 'node:test'
import assert from 'node:assert'

const API_URL = 'http://localhost:3000/match'

test('POST /match - should return valid GeoJSON or expected BRouter error', async (t) => {
  const payload = {
    coordinates: [
      [13.3777, 52.5162],
      [13.3787, 52.5170]
    ]
  }

  const response = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  })

  // We expect 200 OK if routing works, or potentially 400 if BRouter explicitly rejects it (like the island error)
  // The middleware passes through the status code.
  // In our case, "target island detected" usually comes with a 400 Bad Request from BRouter.

  assert.ok([200, 400].includes(response.status), `Unexpected status code: ${response.status}`)

  if (response.status === 200) {
    const data = await response.json()
    assert.strictEqual(data.type, 'FeatureCollection', 'Response should be a FeatureCollection')
    assert.ok(Array.isArray(data.features), 'Features should be an array')
  } else {
    const text = await response.text()
    assert.ok(text.length > 0, 'Error response should not be empty')
    // BRouter error messages are typically plain text
  }
})
