<div align="center">

# 🧳 TripSplit

### Plan the trip together. Split the expenses fairly.
<a href="https://tripsplit-zeta-five.vercel.app">
  <img src="https://img.shields.io/badge/🚀_Live_Demo-Open_TripSplit-2ea44f?style=for-the-badge" alt="Open the TripSplit live demo" />
</a>

![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=nextdotjs)
![React](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-3ECF8E?logo=supabase&logoColor=white)

</div>

---
## 📸 Screenshots

| Home | Trip overview |
|---|---|
| ![Home](docs/home.png) | ![Trip overview](docs/overview.png) |

| Expenses | Add an expense |
|---|---|
| ![Expenses](docs/expenses.png) | ![Add an expense](docs/add-expense.png) |

| Balances | Pay back |
|---|---|
| ![Balances](docs/balances.png) | ![Pay back](docs/pay.png) |
## 📌 What is this?

On a group trip, one friend pays for the hotel, another for dinner, a third for the cab. At the end nobody remembers who owes what.

**TripSplit solves that.** It is a web app where friends add their expenses to a shared trip, the app calculates each person's balance, and it suggests who should pay whom.

## 🔄 How it works

```mermaid
flowchart LR
    A[Create a trip] --> B[Invite friends]
    B --> C[Admin approves]
    C --> D[Add expenses]
    D --> E[See balances]
    E --> F[Pay back]
    F --> G[Receiver confirms ✅]
```

### Example

| Friend | Paid | Share | Result |
|---|---:|---:|---|
| Asha | ₹4,000 | ₹1,450 | 🟢 gets ₹2,550 |
| Ravi | ₹1,200 | ₹1,450 | 🔴 owes ₹250 |
| Meera | ₹600 | ₹1,450 | 🔴 owes ₹850 |
| Zed | ₹0 | ₹1,450 | 🔴 owes ₹1,450 |

## ✨ Features

### 👥 Trips and friends
- Create a trip with a destination and dates
- Invite friends with a link or code
- Admin approves, declines or removes members

### 💸 Expenses
- Split **equally**, by **exact amount**, **percentage** or **weight**
- Live preview of each share before saving
- Warning for possible duplicates
- Private expenses that only you can see

### 🤝 Settling up
- Balances and suggested transfers
- "Pay with UPI" link
- A payment counts only after the receiver confirms it

### 🧾 Receipts and extras
- Upload receipt photos, with optional automatic reading
- Expense inbox to note things down for later
- End-of-day review and in-app reminders
- CSV export

### 🔐 Security
- Database Row Level Security
- Optional two-step sign-in (authenticator app)
- Rate limiting and Content-Security-Policy
- Upload checks, with location data removed from JPEG photos

## 🛠️ Tech stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 16, React 19, TypeScript, CSS |
| Backend | Next.js Server Actions |
| Database, auth, storage | Supabase (PostgreSQL) |
| Testing | Vitest, Playwright |

## 📁 Project structure

```text
tripsplit/
├── app/                      # Pages and server actions
│   ├── dashboard/            # Home after sign-in
│   ├── login/  signup/       # Authentication (login/mfa = second step)
│   ├── join/                 # Join a trip from an invite
│   ├── trips/[id]/           # One trip
│   │   ├── expenses/         # Shared expenses
│   │   ├── private/          # Your private expenses
│   │   ├── balances/         # Who owes whom
│   │   ├── pay/              # Make a payment
│   │   ├── settlements/      # Payment history and confirmation
│   │   ├── members/          # Approve and manage friends
│   │   ├── inbox/            # Notes and receipts for later
│   │   └── review/           # End-of-day review
│   └── *-actions.ts          # Server-side logic
├── components/               # Reusable UI pieces
├── lib/                      # Auth, validation, security helpers
├── src/lib/                  # Money maths: splits, balances, UPI, CSV
├── supabase/
│   ├── migrations/           # Database setup, 0001 to 0009
│   └── verify.sql            # Checks the database is set up
├── tests/                    # Unit, database and browser tests
├── scripts/                  # Demo data
└── proxy.ts                  # Route protection and security headers
```

## 🌐 Deployment

TripSplit is live at **[tripsplit-zeta-five.vercel.app](https://tripsplit-zeta-five.vercel.app)**

| Part | Service |
|---|---|
| Hosting | Vercel |
| Database, sign-in and file storage | Supabase |

**How I deployed it**
1. Pushed the code to GitHub.
2. Created a Supabase project and ran the database migrations.
3. Imported the repository into Vercel.
4. Added the environment variables in Vercel.
5. Set the live address in Supabase's authentication settings.
6. Redeployed. Each push to `main` now deploys automatically.

## 🚀 Getting started

**You need:** Node.js (LTS) and a free [Supabase](https://supabase.com) project.

```bash
git clone https://github.com/YOUR-USERNAME/tripsplit.git
cd tripsplit
npm install
cp .env.example .env.local
```

1. In the Supabase SQL Editor, run the files in `supabase/migrations/` in order, then `supabase/verify.sql`.
2. Add your values to `.env.local`:

```env
NEXT_PUBLIC_SUPABASE_URL=your-project-url
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

3. Run `npm run dev` and open http://localhost:3000

📚 More help: [Windows setup](SETUP-WINDOWS.md) · [Database](MIGRATIONS.md) · [Deployment](DEPLOYMENT.md) · [Security](SECURITY.md)

## 🧪 Testing

```bash
npm test               # unit tests
npm run test:db        # database rules (needs PostgreSQL 16)
npm run test:e2e       # full user journeys (needs PostgreSQL 16)
npm run test:browser   # desktop and mobile
```

## ⚠️ Good to know

- The app records payments; it does not move or verify money.
- One currency per trip.
- Reminders appear inside the app only.

## 👩‍💻 Author

**Rakshita Rajeshkumar Talegaon**

## 📄 License

Released under the [MIT License](LICENSE).
