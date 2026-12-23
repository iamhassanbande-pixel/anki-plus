-- Anki+ : schéma D1 (SQLite). Une seule table contient tout (paquets, notes, cartes, historique, images,
-- réglages) : un enregistrement = (kind, id) + son contenu JSON. Chaque écriture reçoit un numéro `seq`
-- croissant, pour que chaque appareil sache « ce qui a changé depuis la dernière fois ».
-- Une suppression reste une ligne (deleted = 1) : le plus grand `seq` ne redescend donc jamais.

CREATE TABLE records (
  kind              TEXT    NOT NULL CHECK (kind IN ('decks', 'notes', 'cards', 'reviews', 'images', 'settings')),
  id                TEXT    NOT NULL,
  data              TEXT,
  deleted           INTEGER NOT NULL DEFAULT 0,
  -- Horloge de l'appareil au moment de la modification : départage deux versions (la plus récente gagne).
  client_updated_at INTEGER NOT NULL,
  seq               INTEGER NOT NULL,
  updated_at        TEXT    NOT NULL,
  PRIMARY KEY (kind, id)
);

CREATE UNIQUE INDEX records_seq_idx ON records (seq);
