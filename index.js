const { Client, LocalAuth } = require("whatsapp-web.js");
const qrcode = require("qrcode-terminal");
const { google } = require("googleapis");
const { authenticate } = require("@google-cloud/local-auth");
const { join } = require("path");
const { existsSync, readFileSync, writeFileSync } = require("fs");

// ===== CONFIG =====
const SPREADSHEET_ID = "1ZTHtEmea25PM812xwThDf0b7gTqmk7-RiCD1pBaoHF4";
const MY_NAME = "Kaviya Bharathi B";
const SHEET_NAME = "FEB 26"; // Only sheet name

const VALID_STATUS = [
  "PRESENT","WFH","REMOTE","HD","CL","PL","SL",
  "C/O","LOP","OFF","N/A","CLIENT HOLIDAY","RH",
];

const SCOPES = ["https://www.googleapis.com/auth/spreadsheets"];
const TOKEN_PATH = join(__dirname, "token.json");

// ===== GOOGLE AUTH =====
async function authorize() {
  if (existsSync(TOKEN_PATH)) {
    const credentials = require("./oauth.json").installed;
    const { client_secret, client_id, redirect_uris } = credentials;

    const oAuth2Client = new google.auth.OAuth2(
      client_id,
      client_secret,
      redirect_uris[0]
    );

    const token = JSON.parse(readFileSync(TOKEN_PATH, "utf8"));
    oAuth2Client.setCredentials(token);
    return oAuth2Client;
  }

  const authClient = await authenticate({
    scopes: SCOPES,
    keyfilePath: join(__dirname, "oauth.json"),
  });

  writeFileSync(TOKEN_PATH, JSON.stringify(authClient.credentials));
  return authClient;
}

// ===== HELPERS =====
function normalize(value) {
  return String(value || "").trim().toUpperCase();
}

function isMatchingDay(cellValue, todayNumber) {
  if (!cellValue) return false;
  const raw = String(cellValue).trim().toLowerCase();

  const clean = raw.replace(/(st|nd|rd|th)$/i, "");
  return clean === String(todayNumber);
}

function columnToLetter(col) {
  let letter = "";
  while (col >= 0) {
    letter = String.fromCharCode((col % 26) + 65) + letter;
    col = Math.floor(col / 26) - 1;
  }
  return letter;
}

// ===== MAIN LOGIC =====
async function updateAttendance(message, statusInput) {
  try {
    if (!statusInput) {
      return message.reply("No status provided. Example: A PRESENT");
    }

    const status = normalize(statusInput);

    if (!VALID_STATUS.includes(status)) {
      return message.reply(`Invalid status.\nAllowed: ${VALID_STATUS.join(", ")}`);
    }

    const today = new Date();
    const todayNumber = today.getDate();

    const authClient = await authorize();
    const sheets = google.sheets({ version: "v4", auth: authClient });

    // Read FULL sheet
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: `'${SHEET_NAME}'`,
    });

    const values = res.data.values;

    if (!values || values.length === 0) {
      return message.reply("Sheet is empty.");
    }

    // ===== FIND DATE COLUMN =====
    let dateColIndex = -1;

    for (let row of values) {
      for (let colIndex = 0; colIndex < row.length; colIndex++) {
        if (isMatchingDay(row[colIndex], todayNumber)) {
          dateColIndex = colIndex;
          break;
        }
      }
      if (dateColIndex !== -1) break;
    }

    if (dateColIndex === -1) {
      return message.reply(`Date column for ${todayNumber} not found.`);
    }

    // ===== FIND NAME ROW =====
    let nameRowIndex = -1;
    const normalizedName = normalize(MY_NAME);

    for (let i = 0; i < values.length; i++) {
      if (values[i].some(cell => normalize(cell) === normalizedName)) {
        nameRowIndex = i;
        break;
      }
    }

    if (nameRowIndex === -1) {
      return message.reply("Your name not found in sheet.");
    }

    const existingValue = values[nameRowIndex][dateColIndex];

    if (existingValue && existingValue.trim() !== "") {
      return message.reply(`Already marked as ${existingValue}`);
    }

    // ===== UPDATE CELL =====
    const colLetter = columnToLetter(dateColIndex);
    const rowNumber = nameRowIndex + 1;

    const updateRange = `'${SHEET_NAME}'!${colLetter}${rowNumber}`;

    await sheets.spreadsheets.values.update({
      spreadsheetId: SPREADSHEET_ID,
      range: updateRange,
      valueInputOption: "USER_ENTERED",
      requestBody: { values: [[status]] },
    });

    return message.reply(`Attendance marked as ${status}`);
  } catch (err) {
    console.error("ERROR:", err);
    return message.reply("System error occurred.");
  }
}

// ===== WHATSAPP BOT =====
const client = new Client({
  authStrategy: new LocalAuth(),
});

client.on("qr", qr => {
  qrcode.generate(qr, { small: true });
});

client.on("ready", () => {
  console.log("Bot Ready 🔥");
});

client.on("message_create", async message => {
  if (!message.fromMe) return;

  const msg = message.body.trim();

  if (msg.toLowerCase().startsWith("a ")) {
    const status = msg.substring(2);
    await updateAttendance(message, status);
  }
});

client.initialize();