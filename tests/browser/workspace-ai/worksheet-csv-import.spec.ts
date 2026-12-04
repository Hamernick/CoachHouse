import { expect, test } from "@playwright/test"

test("imports into the open worksheet and reviews a merge before writing", async ({ page }) => {
  const viewId = "10000000-0000-4000-8000-000000000101"
  const tableId = "10000000-0000-4000-8000-000000000102"
  const rowId = "10000000-0000-4000-8000-000000000103"
  const columns = ["ID","City"].map((label,i) => ({key:"column_"+(i+1),label,type:"text",options:[],writable:true}))
  const writes: Record<string,unknown>[] = []
  let newTab = ""
  let lost = false
  await page.route("**/__fixture/budget-table/read", async route => {
    const cmd = route.request().postDataJSON()
    let data:unknown
    switch(cmd.action) {
      case "read": data = {view:{id:cmd.viewId,tableId,name:cmd.viewId===newTab?"Import":"Roster",revision:1,source:"table",
        config:{columns:columns.map(c=>c.key),filter:null,sort:{column:"column_1",direction:"asc"}}},columns,rows:[],total:0,
        page:0,canEdit:true,provenance:null};break
      case "native_table_access": data={revision:3,canManage:false,canUseWorkspaceAccess:false,bindings:[],folders:[],lockedColumns:[]};break
      case "workbook_tabs": data=newTab ? [{viewId,name:"Roster"},{viewId:newTab,name:"Import"}]:[];break
      case "workbook_merge_preview": data={viewId,tableId,previewToken:"a".repeat(64),canInsert:true,rows:[{
        sourceRecord:1,status:"matched",incoming:{column_1:"001",column_2:"New"},matches:[{rowId,revision:7,current:{column_1:"001",column_2:"Old"}}],
      }]};break
      case "workbook_merge_rows":
      case "workbook_append_rows":
        writes.push(cmd)
        if (!lost && cmd.action==="workbook_append_rows") {lost=true;await route.fulfill({json:{ok:false,code:"unavailable",error:"Lost response"}});return}
        data={viewId,tableId,requestId:cmd.requestId};break
      case "workbook_new_sheet": writes.push(cmd);newTab=cmd.newViewId;data={viewId:newTab,workbookId:viewId,revision:1};break
      default: throw Error("Unexpected worksheet command "+cmd.action)
    }
    await route.fulfill({json:{ok:true,data}})
  })
  await page.goto("/worksheet-import-preview.html?saved")
  for(const mode of ["merge","append","new"]) {
    const input=page.getByLabel("Choose worksheet CSV")
    await input.setInputFiles({name:"Import.csv",mimeType:"text/csv",buffer:Buffer.from("ID,City\n001,New")})
    const dialog=page.getByRole("dialog",{name:"Import CSV"})
    await dialog.getByLabel("Import action").selectOption(mode)
    await dialog.getByRole("checkbox",{name:/Share the imported/}).check()
    if(mode==="merge"){
      await dialog.getByLabel("Match rows by").selectOption("column_1")
      await dialog.getByRole("checkbox",{name:/Share the imported/}).check()
      await dialog.getByRole("button",{name:"Review matches"}).click()
      await expect(dialog.getByRole("button",{name:"Apply merge"})).toBeDisabled()
      await dialog.getByLabel("Action for row 1").selectOption(rowId)
      await dialog.getByRole("checkbox",{name:/City.*Old.*New/}).check()
      await dialog.getByRole("button",{name:"Apply merge"}).click()
      await expect(dialog).toHaveCount(0)
      expect(writes[0]).toMatchObject({decisions:[{action:"update",rowId,rowRevision:7,columns:["column_2"]}],accessRevision:3})
    } else if(mode==="append"){
      await dialog.getByRole("button",{name:"Append rows"}).click()
      await dialog.getByRole("button",{name:"Retry same request"}).click()
      await expect(dialog).toHaveCount(0)
      expect(writes[2]).toEqual(writes[1])
    } else {
      await dialog.getByRole("button",{name:"Create sheet"}).click()
      await expect(page.getByRole("navigation",{name:"Workbook sheets"}).getByRole("button",{name:"Import"})).toHaveAttribute("aria-current","page")
    }
  }
})
