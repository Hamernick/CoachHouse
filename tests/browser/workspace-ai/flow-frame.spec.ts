import { expect, test } from "@playwright/test"

test("React Flow waits for layout and retains its viewport through a brief collapse", async ({ page }) => {
  await page.goto("/?flow-frame")
  const frame = page.getByTestId("flow-frame")
  const flow = frame.locator(".react-flow")
  const viewport = flow.locator(".react-flow__viewport")
  const initializations = page.getByTestId("flow-initializations")
  const errors = page.getByTestId("flow-errors")
  const expand = page.getByRole("button", { name: "Expand frame" })
  await expect(frame).toHaveCSS("width", "0px")
  await expect(flow).toHaveCount(0)
  await expect(initializations).toHaveText("0")

  await expand.click()
  await expect(flow.getByText("Community workshop")).toBeVisible()
  await expect(initializations).toHaveText("1")
  const initialTransform = await viewport.evaluate(element => getComputedStyle(element).transform)

  await page.getByRole("button", { name: "Collapse frame" }).click()
  await expect(frame).toHaveCSS("height", "0px")
  await expect(flow).toHaveCSS("width", "1px")
  await expect(flow).toHaveCSS("height", "1px")
  await page.evaluate(() => window.dispatchEvent(new Event("resize")))
  await expand.click()
  await expect(flow.getByText("Community workshop")).toBeVisible()
  await expect(initializations).toHaveText("1")
  await expect(viewport).toHaveCSS("transform", initialTransform)
  await expect(errors).toBeEmpty()

  await page.getByRole("button", { name: "Emit meaningful error" }).click()
  await expect(errors).toHaveText("999: Fixture error")
})
