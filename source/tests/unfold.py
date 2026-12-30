"""Opens every group of a list, also those inside others, for tests that need the things themselves."""
JS = "()=>{for(let i=0;i<400;i++){const b=[...document.querySelectorAll('.ghd[aria-expanded=false]')].find(x=>x.offsetParent);if(!b)break;b.click()}}"


async def unfold(page):
    await page.evaluate(JS)
