# CopyAll AI — Multi-Tab & Social Context Extractor for AI
> **State-of-the-Art Browser Extension (Chrome & Firefox)**
> Built for deep AI context extraction, Venice.ai migration/handoff, YouTube transcripts & comments, and 𝕏 (Twitter) Private Lists.

---

## 🌟 ძირითადი შესაძლებლობები (Key Features)

1. **მრავალტაბიანი ექსტრაქცია ერთდროულად (Multi-Tab Batch Extraction)**:
   - ერთი კლიკით ამოიღეთ სუფთა, სტრუქტურირებული კონტექსტი ერთი, რამდენიმე ან ფანჯრის ყველა ტაბიდან.
   - ფილტრაციის პილულები: `ყველა ტაბი`, `მიმდინარე`, `🎬 YouTube`, `𝕏 Twitter`, `🤖 AI ჩატები`.
2. **Venice.ai პირდაპირი ინექცია & სესიის გადამტანი (Session Migrator & Injector)**:
   - ღილაკი **`🚀 Venice.ai-ში გაგზავნა`**: მომენტალურად პოულობს ან ხსნის `venice.ai/chat`-ს და კონტექსტს პირდაპირ სვამს შეტყობინების ველში (React state trigger-ით).
   - ავტომატურად ამოიცნობს AI ჩატებს (Venice, ChatGPT, Claude, Gemini, DeepSeek) და აფორმატებს `[USER]` / `[ASSISTANT]` სუფთა სესიად კოდის ბლოკების შენარჩუნებით.
3. **YouTube Deep Extractor**:
   - სრული მეტამონაცემები (სათაური, არხი, ნახვები, ხანგრძლივობა).
   - სრული აღწერა (Description) და Chapters/თაიმკოდები.
   - **სრული ტრანსკრიპტი (TimedText API)**: უკლიკოდ, მომენტალურად (ქართული, ინგლისური ან ავტომატური სუბტიტრები) თაიმკოდებით `[MM:SS]` ან სუფთა ტექსტად.
   - **აუდიტორიის კომენტარები**: ავტორებით, თარიღებითა და მოწონებებით.
4. **𝕏 (Twitter) Live Auto-Scroll Harvester (პრივატული სიები & თრედები)**:
   - 𝕏-ის Virtual DOM-ის გვერდის ავლით: ავტო-სქროლვისა და `MutationObserver`-ის საშუალებით აგროვებს ყველა პოსტს პრივატული სიებიდან (`x.com/i/lists/*`), ბუკმარკებიდან და თრედებიდან უდანაკარგოდ.
   - მოტივტივე HUD პანელი გვერდზე: `⚡ CopyAll Harvester: X tweets [Pause / Stop]`.
5. **ტოკენების მთვლელი & Smart Auto-Chunker**:
   - BPE ტოკენების რეალისტური მთვლელი (ქართული უნიკოდისა და ლათინური ტექსტის ზუსტი გათვლით).
   - დიდი კონტექსტის ნაწილებად დაყოფა (`16k`, `32k`, `64k`, `128k`) ერთი კლიკის ღილაკებით: `[ნაწილი 1/3]`, `[ნაწილი 2/3]`, `[ნაწილი 3/3]` და AI მოდელისთვის განკუთვნილი სინქრონიზაციის ინსტრუქციით.
6. **ორმაგი რეჟიმი (Popup + Sidebar)**:
   - სტანდარტული Popup ფანჯარა + ერთი კლიკით საიდბარში გადატანა (`📐 საიდბარად გახსნა`).
   - პარამეტრებიდან შესაძლებელია აიქონზე კლიკით პირდაპირ საიდბარის გახსნის მუდმივი ჩართვა.
7. **ორენოვანი ინტერფეისი (`🇬🇪 KA / 🇬🇧 EN`) & Obsidian Glass Dark Theme**.

---

## 🚀 ინსტალაციის ინსტრუქცია (Installation)

პროექტი არ საჭიროებს არანაირ `npm install`-ს ან ბილდ-სისტემას. ორივე ბრაუზერისთვის ფოლდერები პირდაპირ მზა მდგომარეობაშია.

### 🌐 Google Chrome / Chromium (Brave, Edge, Opera):
1. გახსენით ბრაუზერი და შედით მისამართზე: `chrome://extensions`
2. ზედა მარჯვენა კუთხეში ჩართეთ **Developer mode** (დეველოპერის რეჟიმი).
3. დააჭირეთ მარცხენა ღილაკს **Load unpacked** (გაშლილი პაკეტის ჩატვირთვა).
4. აირჩიეთ ფოლდერი:
   ```text
   /home/akaki/Desktop/CopyAll Extension/chrome-extension
   ```
5. ექსტენშენი მზადაა! დაამაგრეთ (Pin) ინსტრუმენტების პანელზე.

### 🦊 Mozilla Firefox:
1. გახსენით Firefox და შედით მისამართზე: `about:debugging#/runtime/this-firefox`
2. დააჭირეთ ღილაკს **Load Temporary Add-on...** (დროებითი დამატების ჩატვირთვა).
3. შედით ფოლდერში:
   ```text
   /home/akaki/Desktop/CopyAll Extension/firefox-extension
   ```
   და აირჩიეთ `manifest.json`.
4. Firefox-ში საიდბარი ხელმისაწვდომია `sidebar_action`-ის მეშვეობით!

---

## ⌨️ ცხელი კლავიშები (Shortcuts)
- `Alt + Shift + C` — ექსტენშენის გახსნა (Popup ან Sidebar)
- `Alt + Shift + X` — მიმდინარე ტაბის მომენტალური კოპირება AI-სთვის (Quick Copy)

---

## 🎨 Nano Banana Icon Prompts (აიქონის გენერაციის პრომპტი)

თუ მომავალში დაგჭირდებათ აიქონის ხელახლა გენერაცია **Nano Banana**-ში:

> **Master Squircle Prompt:**
> `App icon design for a state-of-the-art browser extension called "CopyAll AI", macOS Big Sur / iOS squircle icon style, dark obsidian background (#0B0F19). In the center, multiple glowing translucent glassmorphic browser tab layers stacking and converging into a single radiant cyan and electric violet AI neural crystal core / clipboard symbol. Subtle neon rim lighting, crisp vector-like edges, ultra-clean minimalist tech aesthetic, high contrast, legible at small 32x32 and 128x128 pixel sizes, no text, no letters, 3D octane render, 8k resolution.`

გამზადებული სურათის ზომებად დასაჭრელად:
```bash
python3 scripts/generate-icons.py /path/to/generated_image.png
```

---

## 🔄 ფაიერფოქსის სინქრონიზაცია & პაკეტირება
თუ `chrome-extension/`-ში რაიმეს შეცვლით, ერთი ბრძანებით ავტომატურად სინქრონიზდება Firefox-ის ვერსია და შეიქმნება `.zip` არქივები `dist/` ფოლდერში:
```bash
node scripts/sync-firefox.mjs
```

ტესტების გაშვება:
```bash
node scripts/verify-extractors.mjs
```
