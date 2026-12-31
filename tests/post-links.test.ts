import { describe, expect, it } from "vitest"
import {
  canonicalPostUrl,
  fullPostUrl,
  isSharingUrl,
} from "@/lib/media/post-links"
const metadata = {
  platform: "tiktok",
  videoId: "7539876543210000001",
  creator: "alice",
  canonicalLink: null,
  mediaKind: "video",
}
describe("history platform links", () => {
  it("keeps full Pin IDs, separates short shares and rejects lookalike sites", () => {
    const videoId = "1098245059138853643"
    const link = `https://www.pinterest.com/pin/${videoId}/`
    expect(
      fullPostUrl(`https://www.pinterest.co.uk/pin/name--${videoId}/sent/?a=b`)
    ).toBe(link)
    expect(fullPostUrl(`https://jp.pinterest.com/pin/${videoId}/`)).toBe(link)
    expect(
      canonicalPostUrl({
        ...metadata,
        platform: "pinterest",
        videoId,
        canonicalLink: "https://pinterest.com/pin/123",
      })
    ).toBe(link)
    expect(isSharingUrl("https://pin.it/3vYQ7zmM5")).toBe(true)
    expect(isSharingUrl(link)).toBe(false)
    for (const invalid of [
      "https://pin.it/abc/123",
      "https://pin.it.invalid/abc",
      "https://pinterest.com.evil.test/pin/1/",
      "https://www.pinterest.com/pin/0/",
      "https://user@pinterest.com/pin/123/",
    ]) {
      expect(fullPostUrl(invalid)).toBeNull()
      expect(isSharingUrl(invalid)).toBe(false)
    }
    expect(fullPostUrl("https://pin.it/3vYQ7zmM5")).toBeNull()
  })
  it("canonicalizes X and Twitter status links without rounding the post ID", () => {
    const id = "1987654321098765432"
    const expected = `https://x.com/demo_1/status/${id}`
    for (const link of [
      expected,
      `https://www.x.com/demo_1/status/${id}/photo/2?share=1`,
      `https://mobile.twitter.com/demo_1/status/${id}/video/1#video`,
      `http://twitter.com/demo_1/statuses/${id}/`,
    ])
      expect(fullPostUrl(link)).toBe(expected)
    expect(fullPostUrl(`https://x.com/i/web/status/${id}`)).toBe(
      `https://x.com/i/status/${id}`
    )

    const x = { ...metadata, platform: "x", videoId: id, creator: "@demo_1" }
    expect(canonicalPostUrl(x)).toBe(expected)
    expect(
      canonicalPostUrl({
        ...x,
        creator: null,
        canonicalLink: `https://twitter.com/demo_1/status/${id}`,
      })
    ).toBe(expected)
    expect(
      canonicalPostUrl({
        ...x,
        canonicalLink: "https://x.com/wrong/status/123",
      })
    ).toBe(expected)
    expect(
      canonicalPostUrl({ ...x, creator: "bad/name", mediaKind: "images" })
    ).toBe(`https://x.com/i/status/${id}`)
    for (const videoId of [
      "0",
      "000123",
      "-1",
      "123abc",
      "18446744073709551616",
    ]) {
      expect(canonicalPostUrl({ ...x, videoId })).toBeNull()
    }
  })

  it("reconstructs full posts from platform identity and validates stored canonical links", () => {
    const expected = "https://www.tiktok.com/@alice/video/7539876543210000001"
    expect(canonicalPostUrl(metadata)).toBe(expected)
    expect(
      canonicalPostUrl({
        ...metadata,
        canonicalLink: expected + "?share=1#tracking",
      })
    ).toBe(expected)
    expect(
      canonicalPostUrl({
        ...metadata,
        canonicalLink: "https://www.tiktok.com/@wrong/video/123",
      })
    ).toBe(expected)
    expect(
      canonicalPostUrl({
        ...metadata,
        canonicalLink: "https://evil.test/@alice/video/7539876543210000001",
      })
    ).toBe(expected)
    expect(canonicalPostUrl({ ...metadata, mediaKind: "images" })).toContain(
      "/photo/"
    )
  })
  it("distinguishes desktop posts with tracking from short and mobile shares", () => {
    for (const link of [
      "https://www.tiktok.com/@alice/video/123?is_from_webapp=1",
      "https://www.instagram.com/reel/AB_cd-12/?igsh=123",
    ])
      expect(fullPostUrl(link)).toBeTruthy()
    for (const link of [
      "https://vm.tiktok.com/ABC/",
      "https://vt.tiktok.com/ABC/",
      "https://www.tiktok.com/t/ABC/",
      "https://m.tiktok.com/v/123.html",
      "https://www.instagram.com/share/ABC",
      "javascript:alert(1)",
      "https://tiktok.com.evil.test/@alice/video/123",
      "https://www.tiktok.com:8443/@alice/video/123",
      "https://twitter.com.evil.test/demo/status/123",
      "https://x.com:8443/demo/status/123",
      "https://user@x.com/demo/status/123",
      "https://x.com/demo/status/123/photo/0",
      "https://x.com/demo/status/123/other",
      "https://x.com/demo/status/-123",
      "https://x.com/demo",
      "https://t.co/abcdef",
    ])
      expect(fullPostUrl(link)).toBeNull()
  })
  it("never turns an internal database identity into a platform ID", () => {
    expect(canonicalPostUrl({ ...metadata, videoId: null })).toBeNull()
    expect(canonicalPostUrl({ ...metadata, videoId: "invalid id" })).toBeNull()
    expect(
      canonicalPostUrl({ ...metadata, platform: "instagram", videoId: "123" })
    ).toBeNull()
    expect(
      canonicalPostUrl({
        ...metadata,
        platform: "instagram",
        videoId: "AbCd-12",
      })
    ).toBe("https://www.instagram.com/p/AbCd-12/")
  })
})

it("requires the canonical post segment itself to match the stored identity", () => {
  expect(
    canonicalPostUrl({
      ...metadata,
      platform: "instagram",
      videoId: "p",
      canonicalLink: "https://www.instagram.com/p/WRONG/",
    })
  ).toBe("https://www.instagram.com/p/p/")
})
