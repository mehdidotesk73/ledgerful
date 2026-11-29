import { describe, expect, it } from 'vitest'
import { browserInfo } from './install'

const UA = {
  iphoneSafari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1',
  ipadDesktop: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
  macSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
  macChrome: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  macEdge: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  firefox: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0',
  android: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
}

describe('browserInfo', () => {
  it('treats every iPhone / iPad browser as Safari underneath: separate app data', () => {
    expect(browserInfo(UA.iphoneSafari, 'iPhone', 5)).toEqual({ family: 'ios', name: 'Safari', separateData: true })
    expect(browserInfo(UA.iphoneChrome, 'iPhone', 5)).toEqual({ family: 'ios', name: 'Chrome on iPhone', separateData: true })
    // iPadOS asks for the desktop site: a Mac user agent, but touch
    expect(browserInfo(UA.ipadDesktop, 'MacIntel', 5).family).toBe('ios')
  })

  it('Safari on a Mac keeps the Dock app apart; Chromium browsers share', () => {
    expect(browserInfo(UA.macSafari, 'MacIntel', 0)).toEqual({ family: 'mac-safari', name: 'Safari', separateData: true })
    expect(browserInfo(UA.macChrome, 'MacIntel', 0)).toEqual({ family: 'chromium', name: 'Chrome', separateData: false })
    expect(browserInfo(UA.macEdge, 'MacIntel', 0)).toEqual({ family: 'chromium', name: 'Edge', separateData: false })
    expect(browserInfo(UA.android, 'Linux armv8l', 5).family).toBe('chromium')
  })

  it('Firefox on a computer', () => {
    expect(browserInfo(UA.firefox, 'MacIntel', 0).family).toBe('firefox')
  })
})
