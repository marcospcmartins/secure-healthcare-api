-- PHI is stored only as AES-256-GCM ciphertext (encrypted by the application).
-- Identifiers are searchable through keyed blind indexes, never in clear text.

CREATE TABLE IF NOT EXISTS patients (
  id            uuid PRIMARY KEY,
  version_id    integer      NOT NULL,
  last_updated  timestamptz  NOT NULL,
  ciphertext    text         NOT NULL
);

CREATE TABLE IF NOT EXISTS patient_identifier_index (
  blind_index   text PRIMARY KEY,
  patient_id    uuid NOT NULL REFERENCES patients (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS encounters (
  id            uuid PRIMARY KEY,
  version_id    integer      NOT NULL,
  last_updated  timestamptz  NOT NULL,
  patient_id    uuid         NOT NULL REFERENCES patients (id),
  ciphertext    text         NOT NULL
);

CREATE INDEX IF NOT EXISTS encounters_by_patient ON encounters (patient_id, last_updated DESC);
