'use strict';

const { OAuth2Client } = require('google-auth-library');

function getGoogleClientId() {
  return String(process.env.GOOGLE_CLIENT_ID || process.env.CLIENT_ID || '').trim();
}

// Google'ın imzaladığı ID token'ı doğrular ve içindeki bilgileri (claims) döndürür.
async function verifyGoogleIdToken(idToken) {
  const clientId = getGoogleClientId();
  if (!clientId) throw new Error('GOOGLE_CLIENT_ID tanımlı değil');

  const client = new OAuth2Client(clientId);
  const ticket = await client.verifyIdToken({ idToken, audience: clientId });
  return ticket.getPayload();
}

module.exports = { getGoogleClientId, verifyGoogleIdToken };
