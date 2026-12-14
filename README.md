# Halyard Freight: Quote Desk

A small local tool for Halyard Freight brokers (a fictional company). Paste a messy
quote request email and the desk pulls out:

- **Pickup** location
- **Delivery** location
- **Weight** (kg and tons are also converted to lbs)
- **Pickup date** (relative dates like "Friday" or "tomorrow" become a real date, and the original wording is shown)

If the email doesn't give a field, the desk marks it **Missing** and lists what to ask
the customer for. Each request goes into a queue that is saved in the browser
(`localStorage`), so it is still there after a reload. If the browser blocks storage,
the page says so and keeps working without saving.

It has no database, data files, accounts, API keys or internet access, and it doesn't call
an AI model. The email reader is plain JavaScript pattern matching in `public/parser.js`.
It uses only Node.js and no packages.

## Run it

Double-click `start-desk.cmd`, or:

```
node server.js
```

Then open http://localhost:3000. Press Ctrl+C in the terminal to stop it.

## Test the email reader

```
node --test test/
```

## Files

| File | What it does |
| --- | --- |
| `server.js` | Tiny web server using Node.js built-ins. It serves `public/` on 127.0.0.1:3000 only. |
| `public/parser.js` | Reads the email and finds the four fields. |
| `public/app.js` | The page: queue, localStorage and the storage-blocked warning. |
| `public/index.html`, `public/styles.css` | Layout and styling. |
| `test/parser.test.js` | Example emails and expected results. |
