-- The values the company starts with. Prisma runs this file once per database. The Owner changes
-- everything in the app afterwards. Every row has a fixed id and existing rows are skipped, so even
-- running this file by hand again cannot reset a value.
-- Amounts are cents; times are minutes after midnight.

INSERT INTO "PaySection" ("id", "name", "nameSi") VALUES
  ('start_papadam',  'Papadam',  'පපඩම්'),
  ('start_noodles',  'Noodles',  'නූඩ්ල්ස්'),
  ('start_delivery', 'Delivery', 'බෙදාහැරීම'),
  ('start_shop',     'Shop',     'කඩය')
ON CONFLICT DO NOTHING;

INSERT INTO "PayItem" ("id", "sectionId", "name", "nameSi", "unit") VALUES
  ('start_amami',     'start_papadam', 'Amami',     'අමාමි',     'kg'),
  ('start_baby',      'start_papadam', 'Baby',      'බේබි',      'kg'),
  ('start_special',   'start_papadam', 'Special',   'ස්පෙෂල්',   'kg'),
  ('start_flour_bag', 'start_noodles', 'Flour bag', 'පිටි මල්ල', NULL),
  ('start_bundle',    'start_noodles', 'Bundle',    'මිටිය',     NULL)
ON CONFLICT DO NOTHING;

INSERT INTO "PayValue" ("id", "key", "sectionId", "itemId", "value", "startDate", "byUserId", "byName")
SELECT v."id", v."key", v."sectionId", v."itemId", v."value", DATE '2026-12-01', 'system', 'Starting value'
FROM (VALUES
  ('start_v01', 'method',      'start_papadam',  NULL,              'GROUP'),
  ('start_v02', 'method',      'start_noodles',  NULL,              'PIECE'),
  ('start_v03', 'method',      'start_delivery', NULL,              'HOURS'),
  ('start_v04', 'method',      'start_shop',     NULL,              'FIXED'),
  ('start_v05', 'rate',        NULL,             'start_amami',     '4000'),
  ('start_v06', 'rate',        NULL,             'start_baby',      '5000'),
  ('start_v07', 'rate',        NULL,             'start_special',   '5000'),
  ('start_v08', 'rate',        NULL,             'start_flour_bag', '25000'),
  ('start_v09', 'rate',        NULL,             'start_bundle',    '3000'),
  ('start_v10', 'shiftStart',  'start_delivery', NULL,              '450'),
  ('start_v11', 'shiftEnd',    'start_delivery', NULL,              '990'),
  ('start_v12', 'dayPay',      'start_delivery', NULL,              '200000'),
  ('start_v13', 'hourlyRate',  'start_delivery', NULL,              '25000'),
  ('start_v14', 'partHour',    'start_delivery', NULL,              '30'),
  ('start_v15', 'shiftStart',  'start_shop',     NULL,              '360'),
  ('start_v16', 'shiftEnd',    'start_shop',     NULL,              '1080'),
  ('start_v17', 'dayPay',      'start_shop',     NULL,              '150000'),
  ('start_v18', 'minimumWage', NULL,             NULL,              '120000')
) AS v("id", "key", "sectionId", "itemId", "value")
ON CONFLICT DO NOTHING;

-- Not yet confirmed by the company. Those without a value above stay "Not set" until the Owner enters one.
INSERT INTO "PayConfirmation" ("id", "topic", "itemId") VALUES
  ('split',          'split',      NULL),
  ('settlement',     'settlement', NULL),
  ('bundle_meaning', 'meaning',    'start_bundle'),
  ('partHour',       'partHour',   NULL),
  ('halfDay',        'halfDay',    NULL),
  ('late',           'late',       NULL)
ON CONFLICT DO NOTHING;
