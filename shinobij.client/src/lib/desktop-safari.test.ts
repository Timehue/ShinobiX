import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isDesktopSafari } from "./desktop-safari";

const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15";
const chrome = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";
const firefox = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0";

describe("desktop Safari detection", () => {
    it("matches Safari on a computer", () => {
        assert.equal(isDesktopSafari({ userAgent: mac, maxTouchPoints: 0 }), true);
    });
    it("leaves out an iPad that reports a Mac, and iPhones", () => {
        assert.equal(isDesktopSafari({ userAgent: mac, maxTouchPoints: 5 }), false);
        assert.equal(isDesktopSafari({ userAgent: iphone, maxTouchPoints: 5 }), false);
    });
    it("leaves out Chrome and Firefox", () => {
        assert.equal(isDesktopSafari({ userAgent: chrome, maxTouchPoints: 0 }), false);
        assert.equal(isDesktopSafari({ userAgent: firefox, maxTouchPoints: 0 }), false);
    });
});
