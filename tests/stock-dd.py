from playwright.sync_api import sync_playwright,expect
from urllib.parse import urlsplit
from pathlib import Path
import os,sys
def test(b,root,ut):
 p=b.new_page(viewport=dict(width=360,height=760),is_mobile=True,has_touch=True)
 p.set_default_timeout(4000)
 errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
 date='2026-12-26'
 row=dict(id='a',code='Q1',name='Thuốc A',unit='Lọ',day=date,seq=1,shelf=12,warehouse=0,adjustment=0,machine_raw=10,ending=10,incoming=0,total_only=ut)
 rows=[row,{**row,'id':'b','name':'Thuốc B'}]
 saved=[]
 def serve(route):
  u=urlsplit(route.request.url)
  if u.hostname=='test.invalid':return route.fulfill(path=root/u.path.lstrip('/'))
  data=route.request.post_data_json
  if data['action']=='printStatus':return route.fulfill(json={})
  if data['action']=='stockSave':
   v=data['payload'];saved.append(v)
   row.update(seq=2,dd_qty=v['dd_qty'],ending=10+v['dd_qty'])
  route.fulfill(json=dict(rows=rows,notes={'a':'dd 1240\n','b':'ADDITION'},closed=False,version=str(len(saved)),catalogVersion='catalog'))
 p.route('**/*',serve)
 p.add_init_script("sessionStorage.setItem('"+('kiem-ke-ung-thu' if ut else 'kiem-ke-tt')+".ward-session.v1','test')")
 p.goto('https://test.invalid/kiem-ke-tt/index.html?day='+date)
 p.locator('[data-id="b"] .drug-name').first.click()
 assert not p.locator('#dailySurplus').count()
 p.click('#cancel')
 a=p.locator('[data-id="a"] .drug-name').first
 a.click()
 dd=p.locator('#dailySurplus')
 if ut:assert not dd.count()
 else:
  expect(dd).to_have_value('')
  dd.fill('-1');assert not dd.evaluate('e=>e.validity.valid')
  dd.fill('2');expect(p.locator('#fields')).to_contain_text('10 + Dược dư 2 = 12')
  p.click('#stockEditor .primary')
  expect(p.locator('#stockEditor')).not_to_be_visible()
  assert saved[0]['dd_qty']==2
  a.click();expect(dd).to_have_value('2')
  dd.fill('0');expect(p.locator('#fields')).to_contain_text('10 + Dược dư 0 = 10')
 assert not errors,errors
 p.close()
if __name__=='__main__':
 with sync_playwright() as pw:
  b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
  test(b,Path(sys.argv[1]),'--onco' in sys.argv)
  b.close()
