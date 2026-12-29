from playwright.sync_api import sync_playwright, expect
from datetime import datetime,timedelta
from pathlib import Path
import json, subprocess, tempfile, shutil, sys, os, socket, time, urllib.request, zipfile
ROOT=Path.cwd()
OUT=ROOT/("SellBot_UI_results_"+datetime.now().strftime("%Y%m%d_%H%M%S"))
OUT.mkdir()
with socket.socket() as sock:
    sock.bind(("127.0.0.1",0)); port=sock.getsockname()[1]
BASE=f"http://127.0.0.1:{port}"
KEY="local-test-admin-key-123456"
records=[]; errors=[]; http_errors=[]
def check(name, fn):
    try:
        detail=fn(); records.append({'test':name,'status':'PASS','detail':detail or ''})
    except Exception as e:
        records.append({'test':name,'status':'FAIL','detail':str(e)[:600]})
    print(records[-1],flush=True)
def shot(page,name): page.screenshot(path=OUT/name,full_page=True,animations='disabled')
def main():
    if len(sys.argv)!=2:
        raise SystemExit("Usage: python tests/ui_test.py . (or path to release ZIP)")
    archive=Path(sys.argv[1]).resolve()
    if not archive.exists():
        raise SystemExit("Source not found: "+str(archive))
    if not shutil.which("node"):
        raise SystemExit("Install Node.js 24+ first.")
    # Source ZIP stays untouched; extracted copy and DB are isolated and removed afterward.
    with tempfile.TemporaryDirectory(prefix="sellbot-ui-") as td:
        tmp=Path(td)
        if archive.is_dir():
            for name in ("server.mjs","automation.mjs","index.html","admin.html","icon.svg","app.webmanifest"):
                shutil.copy2(archive/name,tmp/name)
        else:
            with zipfile.ZipFile(archive) as z:
                for member in z.infolist():
                    dest=(tmp/member.filename).resolve()
                    if not dest.is_relative_to(tmp):
                        raise ValueError("Unsafe ZIP path")
                z.extractall(tmp)
        candidates=list(tmp.rglob("server.mjs"))
        if len(candidates)!=1:
            raise ValueError("Expected one server.mjs")
        env=dict(os.environ,DB=str(tmp/"test.db"),PORT=str(port),HOST="127.0.0.1",ADMIN_KEY=KEY,MODEL="",SP_WEBHOOK="")
        log=(OUT/"server.log").open("w",encoding="utf-8")
        server=subprocess.Popen(["node","server.mjs"],cwd=candidates[0].parent,env=env,stdout=log,stderr=subprocess.STDOUT)
        try:
            for attempt in range(100):
                if server.poll() is not None:
                    raise RuntimeError("Server stopped: see server.log")
                try:
                    with urllib.request.urlopen(BASE+"/products",timeout=1) as r:
                        if r.status==200: break
                except OSError: time.sleep(0.1)
            else: raise RuntimeError("Server startup timed out")
            run_browser()
        finally:
            server.terminate()
            try: server.wait(timeout=5)
            except subprocess.TimeoutExpired:
                server.kill(); server.wait()
            log.close()
            (OUT/"test_results.json").write_text(json.dumps({"tests":records,"page_errors":errors,"http_errors":http_errors},ensure_ascii=False,indent=2),encoding="utf-8")
        print("Results:",OUT)
        if any(r["status"]=="FAIL" for r in records):
            raise SystemExit(1)

def run_browser():
    with sync_playwright() as p:
        browser=p.chromium.launch(headless=True)
        ctx=browser.new_context(viewport={'width':1440,'height':1000},locale='vi-VN',timezone_id='Asia/Ho_Chi_Minh',accept_downloads=True)
        ctx.route('https://example.org/**',lambda route:route.fulfill(status=200,content_type='text/html',body='<h1>Test affiliate landing page</h1>'))
        customer=ctx.new_page(); admin=ctx.new_page()
        for page in [customer,admin]:
            page.on('pageerror',lambda err:errors.append(str(err)))
            page.on('response',lambda response:http_errors.append({'status':response.status,'url':response.url}) if response.status>=400 else None)
        customer.goto(BASE); expect(customer.locator('#cards article')).to_have_count(3)
        shot(customer,'01_SellBot_Trang_khach.png')
        def ask(q):
            customer.get_by_role('textbox',name='Câu hỏi').fill(q)
            with customer.expect_response(lambda r:r.url.endswith('/ask')) as result:
                customer.get_by_role('button',name='Tư vấn').click()
            data=result.value.json()
            expect(customer.locator('#reply')).to_contain_text('Bộ lọc')
            return data
        def budget():
            d=ask('chuột dưới 150k'); assert len(d['picks'])==1 and d['picks'][0]['price']==129000
            shot(customer,'02_SellBot_Tu_van.png');return d['picks'][0]['name']
        check('Customer: budget 150k',budget)
        def irrelevant():
            d=ask('máy giặt'); shot(customer,'06_SellBot_Khong_co_san_pham.png')
            assert len(d['picks'])==0, 'Truy vấn máy giặt trả về: '+', '.join(x['name'] for x in d['picks'])
        check('Customer: unrelated keyword',irrelevant)
        def low():
            d=ask('tai nghe dưới 50k'); assert not d['picks'];return d['reply']
        check('Customer: no product within budget',low)
        mobile=browser.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,device_scale_factor=1)
        mp=mobile.new_page();mp.goto(BASE);expect(mp.locator('#cards article')).to_have_count(3)
        shot(mp,'05_SellBot_Mobile.png')
        check('Customer: mobile horizontal overflow',lambda: (_ for _ in ()).throw(AssertionError('Overflow')) if mp.evaluate('document.documentElement.scrollWidth > innerWidth') else '390px, no overflow')
        admin.goto(BASE+'/admin')
        shot(admin,'08_Admin_Login.png')
        def wrong():
            admin.locator('input[type=password]').fill('test-wrong')
            admin.get_by_role('button',name='Đăng nhập').click()
            expect(admin.locator('#msg')).to_contain_text('Kiểm tra lại mã quản trị')
        check('Admin: wrong key denied',wrong)
        def login():
            admin.locator('input[type=password]').fill('local-test-admin-key-123456')
            admin.get_by_role('button',name='Đăng nhập').click()
            expect(admin.get_by_role('button',name='Tổng quan')).to_be_visible()
        check('Admin: correct key',login)
        def add(name,price,details,channel='Shopee'):
            admin.get_by_role('button',name='Sản phẩm',exact=True).click()
            f=admin.locator('form[data-action=add]')
            f.locator('[name=channel]').select_option(channel)
            for k,v in {'name':name,'price':str(price),'rate':'10','details':details,'url':'https://example.org/?ref=test'}.items(): f.locator('[name='+k+']').fill(v)
            f.get_by_role('button').click()
            expect(admin.locator('#msg')).to_have_text('Đã lưu')
            expect(admin.get_by_text(name,exact=False).last).to_be_visible()
        check('Admin: create product 1',lambda:add('Tai nghe thử nghiệm',249000,'Nghe nhạc và họp trực tuyến'))
        check('Admin: create product 2',lambda:add('Chuột thử nghiệm',99000,'Chuột không dây cho văn phòng','TikTok Shop'))
        shot(admin,'04_SellBot_Quan_ly_san_pham.png')
        def click():
            customer.reload();expect(customer.locator('#cards article')).to_have_count(2)
            customer.locator('article').filter(has_text='Chuột thử nghiệm').get_by_role('button').click()
            customer.wait_for_url('https://example.org/**')
            assert 'Test affiliate' in customer.locator('h1').inner_text()
            customer.goto(BASE)
        check('Customer: click affiliate link (mock destination)',click)
        def draft():
            admin.get_by_role('button',name='Nội dung',exact=True).click()
            admin.locator('#pick').select_option('1')
            admin.get_by_role('button',name='Soạn caption').click()
            expect(admin.locator('textarea')).not_to_have_value('')
            assert 'Tai nghe thử nghiệm' in admin.locator('textarea').input_value()
            shot(admin,'07_SellBot_Xuong_noi_dung.png')
        check('Admin: generate caption',draft)
        def video():
            with admin.expect_download(timeout=95000) as dl:
                admin.get_by_role('button',name='Xuất MP4').click()
            path=OUT/'test-video.mp4';dl.value.save_as(path)
            js=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-show_format','-of','json',str(path)]))
            s=js['streams'][0];assert s['width']==720 and s['height']==1280
            return f"{s['width']}x{s['height']}, {js['format']['duration']}s"
        if shutil.which('ffmpeg') and shutil.which('ffprobe'):
            check('Admin: export video',video)
        else:
            records.append({'test':'Admin: export video','status':'SKIP','detail':'FFmpeg not installed'})
        def schedule():
        
            due=admin.evaluate("()=>{let d=new Date();return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16)}")
            admin.locator('[name=due]').fill(due)
            admin.get_by_role('button',name='Duyệt và lên lịch').click()
            expect(admin.get_by_text('Chờ đăng thủ công',exact=True)).to_be_visible()
            admin.get_by_role('button',name='Xác nhận đã đăng').click()
            expect(admin.get_by_text('Bạn xác nhận đã đăng')).to_be_visible()
            shot(admin,'09_Admin_Lich_dang.png')
        check('Admin: schedule and confirm manual post',schedule)
        def earn():
            admin.get_by_role('button',name='Đối soát',exact=True).click()
            for k,v in {'id':'1','ref':'test-commission','amount':'24900'}.items(): admin.locator('[name='+k+']').fill(v)
            admin.get_by_role('button',name='Ghi sổ').click()
            expect(admin.get_by_text('test-commission',exact=False)).to_be_visible()
            shot(admin,'10_Admin_Doi_soat.png')
            for k,v in {'id':'1','ref':'test-commission','amount':'24900'}.items(): admin.locator('[name='+k+']').fill(v)
            admin.get_by_role('button',name='Ghi sổ').click()
            expect(admin.locator('#msg')).to_contain_text('mã đối soát trùng')
        check('Admin: commission and duplicate rejection',earn)
        def dashboard():
            admin.get_by_role('button',name='Tổng quan',exact=True).click()
            # Refresh through real subsequent request by relogin
            admin.get_by_role('button',name='Thoát').click()
            login()
            expect(admin.locator('section h1')).to_have_text('24.900 ₫')
            assert admin.locator('.grid article').nth(1).locator('strong').inner_text()=='1'
            shot(admin,'03_SellBot_Admin_Dashboard.png')
            return '24.900 VND; 1 click'
        check('Admin: dashboard totals',dashboard)
        def hide():
            admin.get_by_role('button',name='Sản phẩm',exact=True).click()
            a=admin.locator('article').filter(has_text='Chuột thử nghiệm')
            a.locator('summary').click(); a.get_by_role('button',name='Ẩn sản phẩm').click()
            expect(admin.get_by_text('TikTok Shop · Đã ẩn')).to_be_visible()
            customer.reload();expect(customer.locator('#cards article')).to_have_count(1)
        check('Admin: hide product, customer updates',hide)
        mp.goto(BASE+'/admin'); expect(mp.locator('input[type=password]')).to_be_visible()
        shot(mp,'11_Admin_Mobile_Login.png')
        browser.close()


if __name__=="__main__":
    main()
