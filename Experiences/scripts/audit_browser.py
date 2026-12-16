"""Browser smoke audit against an isolated local server; no production writes."""
import os
import struct
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

BASE = 'http://localhost:4188'
OUT = Path('/private/tmp/matchtime-browser-audit')
OUT.mkdir(exist_ok=True)

def visible(page):
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), 'horizontal overflow'

def add(page, key, value, select=False):
    field = page.locator('#list-input-' + key)
    if select: field.select_option(label=value)
    else: field.fill(value)
    page.locator(f'[data-list-action="add"][data-list="{key}"]').click()

def wrapped(browser, width, height):
    ctx = browser.new_context(viewport={'width': width, 'height': height}, accept_downloads=True)
    page = ctx.new_page(); errors=[]
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.route('**/api/catalog/matches*', lambda route: route.fulfill(status=200,content_type='application/json',body='\u007b\"matches\":[],\"partial\":false,\"scopeLimited\":true,\"stale\":false\u007d'))
    page.goto(BASE+'/wrapped/', wait_until='domcontentloaded')
    page.get_by_role('button',name='Discover your 2026 Tennis Wrapped').click(); visible(page)
    page.get_by_label('Name or nickname').fill('Audit Fan')
    for name in ['Carlos Alcaraz','Iga Świątek']:
        page.locator('#favorite-input').fill(name)
        page.locator('[data-action="add-favorite"]').click()
    add(page,'followedPlayers','Carlos Alcaraz'); add(page,'followedPlayers','Iga Świątek')
    page.get_by_role('button',name='Continue',exact=True).click(); visible(page)
    for tournament in ['Roland-Garros','Wimbledon','US Open','Australian Open','Italian Open']:
        add(page,'favoriteTournaments',tournament)
    for slam in ['Australian Open','Roland-Garros','Wimbledon','US Open']: add(page,'grandSlams',slam,True)
    for surface in ['Hard Court','Clay Court','Grass Court','Carpet Court']: add(page,'surfaces',surface,True)
    page.locator('[data-list-action="up"][data-list="grandSlams"][data-index="1"]').click()
    page.get_by_role('button',name='Continue',exact=True).click(); visible(page)
    page.get_by_label('Your most memorable match').fill('Carlos Alcaraz vs Alexander Zverev — ATP Finals final')
    expect(page.locator('.custom-match-note')).to_contain_text('not verified in the official match catalog')
    page.get_by_label('The moment that made you feel everything').fill('A match to remember')
    page.get_by_label('Favourite rivalry').fill('Alcaraz and Sinner')
    page.get_by_role('button',name='Continue',exact=True).click(); visible(page)
    page.get_by_label('Biggest disappointment').fill('Rain delay')
    page.get_by_label('The player who won you over').fill('Iga Świątek')
    page.get_by_role('button',name='Continue',exact=True).click(); visible(page)
    page.get_by_label('How many matches do you think you watched?').fill('80')
    page.get_by_label('One word for your tennis year').fill('Joy')
    page.get_by_label('The Loyal Believer').check(); page.get_by_label('The Chaos Enjoyer').check()
    page.get_by_label('How emotionally invested were you this season?').select_option('crisis')
    page.get_by_label('Staying up past midnight for a match').check(); page.get_by_label('Watching every single point').check()
    page.get_by_label('What is your tennis aesthetic?').select_option('newYork')
    page.get_by_role('button',name='See my Wrapped').click(); visible(page)
    for _ in range(3): page.get_by_role('button',name='Next chapter').click()
    expect(page.locator('#story-card')).to_contain_text('Carlos Alcaraz vs Alexander Zverev')
    expect(page.locator('#story-card')).to_contain_text('Custom entry')
    with page.expect_download(timeout=30000) as pending: page.get_by_role('button',name='Download this chapter').click()
    download=pending.value; path=OUT/f'wrapped-{width}.png';download.save_as(path);assert path.stat().st_size>1000
    for _ in range(4): page.get_by_role('button',name='Next chapter').click()
    expect(page.locator('#story-card')).to_contain_text('The Midnight Match Warrior')
    with page.expect_download(timeout=30000) as pending_profile: page.get_by_role('button',name='Download this chapter').click()
    profile_png=OUT/f'wrapped-personality-{width}.png';pending_profile.value.save_as(profile_png);assert profile_png.stat().st_size>1000
    page.get_by_role('button',name='Create public link').click(); page.locator('#public-link').wait_for(timeout=20000)
    public=page.locator('#public-link').input_value(); assert public.startswith(BASE+'/w/')
    shared=ctx.new_page(); shared.goto(public,wait_until='domcontentloaded');expect(shared.locator('body')).to_contain_text('Someone shared their Wrapped')
    page.reload(); page.get_by_role('button',name='Continue your Wrapped').click()
    expect(page.get_by_label('Name or nickname')).to_have_value('Audit Fan')
    assert not errors, errors
    page.screenshot(path=str(OUT/f'wrapped-{width}-screen.png'),full_page=True)
    ctx.close(); print(f'PASS Wrapped {width} × {height}: answers, ranking, story, PNG, local share, reload')

def bingo(browser,width,height):
    ctx=browser.new_context(viewport={'width':width,'height':height},accept_downloads=True); page=ctx.new_page();errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.on('dialog',lambda dialog: dialog.accept())
    page.goto(BASE+'/bingo/',wait_until='domcontentloaded');page.get_by_role('button',name='Create your bingo card').click(); visible(page)
    page.locator('#b-title').fill('Audit card')
    for mode in ['ATP','WTA','Grand Slam','Custom','Mixed Tennis']:
        page.get_by_label('Card type').select_option(label=mode);visible(page)
    for size in ['4 × 4','5 × 5','3 × 3']:page.get_by_role('button',name=size,exact=True).click();visible(page)
    for theme in ['The Tennis Club','Clay Season','The Grass Court Diaries','Hard Court Energy','Match Point Scoreboard']:
        page.get_by_role('button',name=theme,exact=True).click();visible(page)
    page.get_by_role('button',name='The Grass Court Diaries',exact=True).click();visible(page)
    signature = page.locator('.bingo-preview .bingo-card-signature')
    expect(signature.locator('a')).to_have_text(['DOWNLOAD MATCH TIME', '@appmatchtime'])
    expect(signature).not_to_contain_text('not affiliated with Wimbledon')
    expect(signature).not_to_contain_text('sem associação oficial com Wimbledon')
    assert page.locator('.bingo-preview').evaluate('(n)=>getComputedStyle(n).backgroundColor') == 'rgb(38, 22, 63)'
    for i in range(9):
        page.locator(f'[data-action="select"][data-index="{i}"]').click()
        page.locator('[data-action="mark"]').click()
    expect(page.locator('body')).to_contain_text('9 / 9')
    stage = page.locator('.bingo-export-stage')
    for fmt,w,h in [('story',1080,1920), ('feed',1080,1350), ('square',1080,1080), ('wide',1600,900)]:
        page.locator('#b-format').select_option(fmt)
        expect(stage).to_have_attribute('data-format',fmt)
        expect(stage.locator('.bingo-cell.is-done')).to_have_count(9)
        expect(stage.locator('.bingo-card-title')).to_have_text('Audit card')
        box = stage.bounding_box()
        assert abs(box['height'] - box['width'] * h/w) < 1
        visible(page)
        with page.expect_download(timeout=30000) as pending:
            page.get_by_role('button',name='Download PNG ↓').click()
        path = OUT/f'bingo-{width}-{fmt}.png'
        pending.value.save_as(path)
        with path.open('rb') as image:
            header = image.read(24)
        assert header.startswith(b'\x89PNG\r\n\x1a\n') and struct.unpack('>II',header[16:24]) == (w*2,h*2)
    page.get_by_role('button',name='Create share link').click()
    page.wait_for_function("() => !!document.querySelector('[data-action=copy]')",timeout=20000)
    page.screenshot(path=str(OUT/f'bingo-{width}-screen.png'),full_page=True)
    page.reload();expect(page.locator('body')).to_contain_text('9 / 9',timeout=20000)
    assert not errors, errors
    ctx.close();print(f'PASS Bingo {width} × {height}: modes, sizes, themes, completion, PNG, local share, reload')

with sync_playwright() as p:
    browser=p.chromium.launch(headless=True,executable_path='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args=['--no-sandbox'])
    try:
        sizes = [(768,1024)] if os.environ.get('AUDIT_TABLET_ONLY') else [(1280,800),(768,1024),(390,844)]
        for size in sizes: wrapped(browser,*size);bingo(browser,*size)
    finally: browser.close()
