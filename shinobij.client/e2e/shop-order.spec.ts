import { expect, test } from "@playwright/test";
import { WILD_BINDING_SEAL_HOLD_CAP as cap } from "../../shared/wild-binding";
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from "./helpers/ui-audit-runtime";

test("the seal shelf and order dialog agree on full and nearly full stacks", async ({ page }) => {
    const save = uiAuditSave();
    save.character = {
        ...save.character,
        ryo: 1_000_000,
        itemStacks: [
            { itemId: "beast-seal-worn", count: cap },
            { itemId: "beast-seal-reinforced", count: cap - 3 },
        ],
    };
    const runtime = await installUiAuditRuntime(page, save);
    await expectUiAuditBoot(page, runtime, "shop");
    const full = page.locator(".shop-item-button").filter({ hasText: "Worn Beast Seal" });
    await expect(full).toHaveAttribute("data-available", "false");
    await full.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("button", { name: "At carry limit (" + cap + ")" })).toBeDisabled();
    await expect(dialog.getByRole("spinbutton")).toHaveCount(0);
    await dialog.locator(".item-popup-close").click();
    const almostFull = page.locator(".shop-item-button").filter({ hasText: "Reinforced Beast Seal" });
    await expect(almostFull).toHaveAttribute("data-available", "true");
    await almostFull.click();
    await dialog.getByRole("button", { name: "Max", exact: true }).click();
    await expect(dialog.getByRole("spinbutton")).toHaveValue("3");
    await expect(dialog.getByRole("button", { name: "More" })).toBeDisabled();
    await expect(dialog.getByRole("button", { name: /Buy 3 for/ })).toBeEnabled();
});
