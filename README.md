# Agreed

A web app for writing down agreements between people: selling a bike, renting out an apartment, lending money to a friend, hiring someone for a job, a car accident, or anything else. Everyone involved adds their part from their own phone, photos are added as evidence, and everyone signs. Once signed, the contract is locked, and anyone in it can check that nothing was changed afterwards.

## Run it

```bash
npm install
npm start          # http://localhost:3000
npm run dev        # same, restarts when server code changes
npm test           # server tests
```

Needs Node.js 24 or newer (uses the built-in `node:sqlite`).

## Contract types

All defined in [`public/js/templates.js`](public/js/templates.js), shared by the browser and the server:

| Type | Roles | Example fields |
|---|---|---|
| Sale of an item | Seller, Buyer | item, serial number, price, handover date, condition, sold as is |
| Rental / handover | Owner, Renter | what, from/until, rent, deposit, condition at handover |
| Loan between people | Lender, Borrower | amount, paid on, due date, interest, repayment plan |
| Service / job | Client, Service provider | work, price, deadline, payment terms |
| Car accident report | Driver (any number) | time, place; each driver: plate, insurer, the 17 standard circumstances |
| Blank contract | Party | title + your own terms |

Every contract can also have extra free-text terms, any number of people, and **witnesses**.
Adding a new type means adding one object to `templates.js`.

## How it works

| Feature | How |
|---|---|
| **Private by default** | No accounts. Each person gets a secret access key when they start or join. The server only stores a SHA-256 hash of each key. A wrong key and a missing contract give the same answer, so codes can't be guessed. |
| **Invites** | One QR code / link per invited person, usable once. The secret sits after `#`, which browsers never send to servers. |
| **Who can change what** | Everyone can edit the agreed facts until signing starts, and every change is logged with what changed. Each person's own details can only be edited by them. |
| **Photos can't be swapped** | Taken from the live camera in the page (no file upload). Fingerprinted (SHA-256) in the browser and checked again by the server. The server records its own receive time. |
| **Signing** | Each signature is tied to the fingerprint of the exact content the person saw. Once anyone signs, nothing can change. When everyone has signed the same content, it locks. |
| **Tamper check** | Re-hashes every photo and signature and recomputes the contract's fingerprint. |
| **Screenshots** | Websites can't block them, so images are watermarked with the viewer's name, and every view is logged. |
| **Print / PDF** | A clean print page with the full contract, signatures and fingerprints; the browser's print dialog can save it as PDF. |

## Structure

```
server/
  index.js         starts the server
  app.js           API routes, access control, signing and locking
  db.js            SQLite tables
  integrity.js     fingerprints (SHA-256), canonical JSON, IDs and secrets
public/
  index.html       the single page
  css/style.css
  js/templates.js  contract types (shared with the server)
  js/app.js        page router (#/d/<id>/people, …)
  js/api.js        talks to the server, stores access keys
  js/ui.js         DOM helpers, watermarking, hashing
  js/views/        one file per screen
test/              API tests (node:test)
```

## Not legal advice

This app helps people write down and sign what they agreed. It is not legal advice. Some contracts need a special form by law (for example buying property in Finland), and for large amounts a lawyer is worth it.

## Not done yet

- **HTTPS hosting:** browsers only allow the camera on `https://` or `localhost`, so real phones need it.
- **Offline mode**, **email notifications**, and an **AI check** for suspicious photos.
