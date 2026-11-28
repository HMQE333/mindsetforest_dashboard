import { describe, expect, it } from "vitest";
import { isPinUrl, socialNoteContent, socialVideoUrl } from "@/lib/social-video";

describe("socialVideoUrl", () => {
  it("finds reel and short links in text", () => {
    expect(socialVideoUrl("look https://www.instagram.com/reel/C9xYz12AbCd/?igsh=abc great")).toBe("https://www.instagram.com/reel/C9xYz12AbCd/?igsh=abc");
    expect(socialVideoUrl("https://vm.tiktok.com/ZMabc123/")).toBe("https://vm.tiktok.com/ZMabc123/");
    expect(socialVideoUrl("https://x.com/someone/status/1234567890")).toBe("https://x.com/someone/status/1234567890");
    expect(socialVideoUrl("https://youtube.com/shorts/abcdefghijk")).toBe("https://youtube.com/shorts/abcdefghijk");
  });
  it("finds Facebook video links, the Share button's too", () => {
    expect(socialVideoUrl("https://www.facebook.com/share/v/1E1cLGRLTs/")).toBe("https://www.facebook.com/share/v/1E1cLGRLTs/");
    expect(socialVideoUrl("zobacz https://www.facebook.com/share/r/18abCdEf/?mibextid=xyz!")).toBe("https://www.facebook.com/share/r/18abCdEf/?mibextid=xyz");
    expect(socialVideoUrl("https://m.facebook.com/reel/123456789")).toBe("https://m.facebook.com/reel/123456789");
    expect(socialVideoUrl("https://fb.watch/abcDEF123/")).toBe("https://fb.watch/abcDEF123/");
    expect(socialVideoUrl("https://www.facebook.com/someone/videos/987654321/")).toBe("https://www.facebook.com/someone/videos/987654321/");
  });
  it("finds Pinterest pins, short and long, in any country", () => {
    expect(socialVideoUrl("https://pin.it/4AbCdEf")).toBe("https://pin.it/4AbCdEf");
    expect(socialVideoUrl("zobacz https://www.pinterest.com/pin/99360735500167749/ fajne")).toBe("https://www.pinterest.com/pin/99360735500167749/");
    expect(socialVideoUrl("https://pl.pinterest.com/pin/123456/")).toBe("https://pl.pinterest.com/pin/123456/");
    expect(socialVideoUrl("https://www.pinterest.co.uk/pin/123456/sent/?invite_code=x")).toBe("https://www.pinterest.co.uk/pin/123456/sent/?invite_code=x");
    expect(isPinUrl("https://pin.it/4AbCdEf")).toBe(true);
    expect(isPinUrl("https://www.instagram.com/reel/abc/")).toBe(false);
  });
  it("does not take a Pinterest board or profile for a pin", () => {
    expect(socialVideoUrl("https://www.pinterest.com/someone/")).toBeNull();
    expect(socialVideoUrl("https://www.pinterest.com/someone/my-board/")).toBeNull();
  });
  it("does not take a Facebook post or page for a video", () => {
    expect(socialVideoUrl("https://www.facebook.com/share/p/1AbCdEf/")).toBeNull();
    expect(socialVideoUrl("https://www.facebook.com/someone")).toBeNull();
  });
  it("ignores other links", () => {
    expect(socialVideoUrl("https://instagram.com/someprofile")).toBeNull();
    expect(socialVideoUrl("https://example.com/reel/1")).toBeNull();
  });
});

describe("socialNoteContent", () => {
  it("lays the note out", () => {
    const c = socialNoteContent({ url: "https://instagram.com/reel/x", platform: "instagram", author: "ann", title: "T", points: ["a", "b"], transcript: "hello", caption: "cap", cover: "https://s/c.jpg" }, "my take");
    expect(c).toBe("my take\n\nhttps://instagram.com/reel/x (ann)\n\n[image] https://s/c.jpg\n\n**Key points**\n- a\n- b\n\n**Transcript**\nhello\n\n**Caption**\ncap");
  });
});

describe("reel note helpers", () => {
  it("reads the duration after the link", async () => {
    const { noteVideoDuration } = await import("@/lib/social-video");
    expect(noteVideoDuration("hi\n\nhttps://instagram.com/reel/x (ann) · 0:42\n\n[image] y")).toBe("0:42");
    expect(noteVideoDuration("https://instagram.com/reel/x · 2:05")).toBe("2:05");
    expect(noteVideoDuration("https://instagram.com/reel/x (ann)")).toBeNull();
  });
  it("knows a transcript is on its way only for fresh bare reel links", async () => {
    const { transcriptPending } = await import("@/lib/social-video");
    const now = Date.parse("2026-10-31T12:00:00Z");
    expect(transcriptPending("https://www.instagram.com/reel/abc/", "2026-10-31T11:58:00Z", now)).toBe(true);
    expect(transcriptPending("https://www.instagram.com/reel/abc/", "2026-10-31T11:00:00Z", now)).toBe(false);
    expect(transcriptPending("https://www.instagram.com/reel/abc/\n\n**Transcript**\nhi", "2026-10-31T11:59:00Z", now)).toBe(false);
    expect(transcriptPending("https://example.com", "2026-10-31T11:59:00Z", now)).toBe(false);
  });
});
