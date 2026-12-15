import { describe, expect, it } from "vitest";
import { isSensitivePath } from "@/components/meta-pixel";

describe("Meta Pixel placement", () => {
  it("never loads on staff pages or API routes", () => {
    for (const p of ["/dashboard", "/dashboard/leads/abc", "/staff/sign-in", "/api/leads"]) expect(isSensitivePath(p)).toBe(true);
    for (const p of ["/", "/quote/home-auto", "/quote/business", "/privacy", "/dashboards-info"]) expect(isSensitivePath(p)).toBe(false);
  });
});
