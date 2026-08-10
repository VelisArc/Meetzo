from playwright.sync_api import sync_playwright

def run():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page()
        page.goto("http://localhost:3002/auth", wait_until="networkidle")
        page.screenshot(path="/home/jules/verification/screenshots/auth_page_new.png")
        browser.close()

if __name__ == "__main__":
    run()
