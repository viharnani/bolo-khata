# Bolo Khata: bolo, khata likh jayega

**A voice-first udhaar (credit) ledger for kirana shops and street vendors.**

The shopkeeper taps the mic and says *"Ramesh ko 340 ka udhaar, do kilo atta aur tel"*. Bolo Khata writes the entry, reads it back aloud for a one-tap (or one-word) confirmation, and updates Ramesh's balance. No typing and no menus, and it works in Hindi (Devanagari or Hinglish) and English.

## Run it (one command, no keys)

```bash
git clone https://github.com/viharnani/bolo-khata && cd bolo-khata
docker compose up --build
```
Open **http://localhost:3000**. Tap **"Demo dukaan load karo"** for a shop with sample customers.

- No API keys are needed. Speech recognition and read-back use the browser's built-in voice engine, and the Hindi/English understanding is a rules engine in `public/parser.js`.
- Voice needs Chrome/Edge on Android or desktop (Web Speech API) and mic permission. On a browser without speech support, the same sentences can be typed in the box below the mic.
- Optional: set `GEMINI_API_KEY` (see `.env.example`) so that sentences the rules can't understand are sent to Gemini. Without it, the app says "AI key not set" and keeps working.

Without Docker: `node server.js` (Node 20+, zero npm dependencies).

## What you can say

| Say | What happens |
|---|---|
| Ramesh ko 340 ka udhaar, do kilo atta aur tel / रमेश को 340 का उधार | Credit ₹340 to Ramesh, note "2 kilo atta, tel" |
| Sunita ne 500 diye / Sunita se 500 mile / Sunita paid 500 | Payment of ₹500 from Sunita |
| Mohan ko dedh sau ka udhaar | ₹150 (Hindi number words: dedh, dhaai, saadhe, sau, hazaar) |
| Ramesh ka hisaab / Ramesh ka kitna baaki hai | Reads out Ramesh's balance and opens his history |
| Aaj kitna udhaar gaya? | Today's credit and collections |
| Sabse zyada baaki kiska hai? | Top 3 customers who owe the most |
| Haan / Nahi | Confirm or cancel the entry on screen |
| Galat hai, cancel karo | Undo the last entry |

## Built for trust
- **Nothing is saved without confirmation.** Every entry is read back ("Ramesh ko 340 rupaye udhaar. Sahi hai?") and shown with the new balance.
- **"Kaun sa Ramesh?"** When two customers share a name, it asks instead of guessing.
- **Script-proof names.** Hindi speech recognition returns रमेश, but the shop may have saved "Ramesh". Names are transliterated and matched with a spelling tolerance (Mohammad/Mohammed).
- **Every entry keeps the exact sentence spoken**, so any dispute can be checked.
- **WhatsApp reminders** go out with one tap from the customer's page.

## How it works
```
mic -> Web Speech API (hi-IN / en-IN) -> parser.js (rules: amounts, names, intents)
    -> confirm card + speechSynthesis read-back -> server.js (JSON ledger per shop)
            \-> optional: Gemini, only for sentences the rules can't parse
```
- `public/parser.js` understands Hindi/Hinglish/English: number words, Devanagari to Roman, names, items. Covered by tests in `test/`.
- `public/app.js` handles voice capture, the confirmation flow, read-back and the ledger UI.
- `server.js` is a zero-dependency Node HTTP server that stores one JSON ledger per shop (Docker volume `khata-data`).

Run the tests with `npm test`.

## Roadmap (finale)
Kannada and Tamil rules, offline-first PWA with sync, per-customer balance links over WhatsApp, a daily voice summary, and UPI collect links.

Built for **India Runs on Voice** (Scaler × Wispr Flow), Small business track.
