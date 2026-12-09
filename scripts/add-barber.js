#!/usr/bin/env node
// Create or update a barber login (used when Supabase isn't set up).
//
//   npm run add-barber              add a barber, or change their password
//   npm run add-barber -- --list    show barber emails
//   npm run add-barber -- --remove someone@example.com
//
// The password is typed here, hidden, and stored only as a hash in
// data/barbers.json. It is never printed or sent anywhere.

const readline = require("node:readline");
const local = require("../auth-local");

const args = process.argv.slice(2);

if (args[0] === "--list") {
  const emails = local.listEmails();
  console.log(emails.length ? emails.join("\n") : "No barber accounts yet.");
  process.exit(0);
}

if (args[0] === "--remove") {
  if (!args[1]) {
    console.error("Usage: npm run add-barber -- --remove someone@example.com");
    process.exit(1);
  }
  console.log(local.removeAccount(args[1]) ? `Removed ${args[1]}.` : `No account for ${args[1]}.`);
  process.exit(0);
}

if (!process.stdin.isTTY) {
  console.error("Run this in a terminal so the password can be typed hidden: npm run add-barber");
  process.exit(1);
}

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });

function ask(question, hidden = false) {
  return new Promise((resolve) => {
    if (!hidden) return rl.question(question, (a) => resolve(a.trim()));
    // Show the question, but print * instead of each typed character.
    const write = rl._writeToOutput;
    rl._writeToOutput = (s) => {
      if (s.includes(question)) rl.output.write(question);
      else if (s === "\r\n" || s === "\n") rl.output.write(s);
      else rl.output.write("*".repeat(s.length));
    };
    rl.question(question, (a) => {
      rl._writeToOutput = write;
      rl.output.write("\n");
      resolve(a);
    });
  });
}

(async () => {
  console.log("\nicy_cutz – add a barber login\n");

  const email = await ask("Barber email: ");
  if (!/^\S+@\S+\.\S+$/.test(email)) {
    console.error("That doesn't look like an email address.");
    process.exit(1);
  }

  const password = await ask("Password (at least 10 characters): ", true);
  if (password.length < 10) {
    console.error("Password is too short. Use at least 10 characters.");
    process.exit(1);
  }
  const again = await ask("Type the password again: ", true);
  if (again !== password) {
    console.error("The passwords don't match. Nothing was saved.");
    process.exit(1);
  }

  const saved = local.upsertAccount(email, password);
  rl.close();
  console.log(`\nSaved. ${saved} can now log in at /dashboard.html\n`);
})();
