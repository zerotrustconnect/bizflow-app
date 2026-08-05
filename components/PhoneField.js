"use client";

import { COUNTRIES, countryFor, phoneErrorMessage } from "@/lib/phone";

// Reusable "country code + number" pair used by every form that collects a
// phone number. Parent owns the state (dial, number) so it can combine
// them into the stored "+91 9876543210" format on save — see
// lib/phone.js's formatPhone/parsePhone.
export default function PhoneField({ label, required, dial, number, onDialChange, onNumberChange }) {
  const country = countryFor(dial);
  const error = phoneErrorMessage(dial, number);

  return (
    <div>
      <label className="label">{label}{required ? " *" : ""}</label>
      <div className="phone-field-row">
        <select
          className="input phone-cc-select"
          value={dial}
          onChange={(e) => onDialChange(e.target.value)}
          aria-label="Country code"
        >
          {COUNTRIES.map((c) => (
            <option key={c.dial} value={c.dial}>
              {c.flag} {c.dial}
            </option>
          ))}
        </select>
        <input
          className="input phone-number-input"
          type="tel"
          inputMode="numeric"
          placeholder={country.digits ? `${country.digits}-digit number` : "Phone number"}
          value={number}
          maxLength={country.digits ? country.digits : 15}
          onChange={(e) => onNumberChange(e.target.value.replace(/\D/g, ""))}
        />
      </div>
      {error && <p className="error" style={{ marginTop: 4 }}>⚠️ {error}</p>}
    </div>
  );
}
