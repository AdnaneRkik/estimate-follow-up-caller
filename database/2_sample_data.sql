-- Sample data for an example company. The phone numbers are from the range reserved for fiction.
INSERT INTO customers (id, first_name, last_name, phone, time_zone, do_not_call) VALUES
 (1, 'Dana',   'Whitlock', '+13035550114', 'America/Denver', 0),
 (2, 'Marcus', 'Feld',     '+13035550127', 'America/Denver', 0),
 (3, 'Priya',  'Raman',    '+13035550139', 'America/Denver', 0),
 (4, 'Owen',   'Castillo', '+13035550142', 'America/Denver', 0),
 (5, 'Helen',  'Brandt',   '+13035550156', 'America/Denver', 0),
 (6, 'Tom',    'Okafor',   '+13035550163', 'America/Denver', 1),
 (7, 'Lucy',   'Marsh',    '+13035550178', 'America/Denver', 0);

INSERT INTO estimates (id, customer_id, job, includes, not_included, total_cents, sent_on, valid_until, status, attempts, next_call_on) VALUES
 ('EST-2041', 1, 'replacing the gas furnace', 'the new furnace, removing the old one, a new thermostat, the city permit and a 10 year parts warranty', 'any repairs to the ducts', 684000, date('now','-5 days'), date('now','+25 days'), 'open', 0, date('now','-1 day')),
 ('EST-2044', 2, 'installing a ductless heat pump in the garage', 'one indoor unit, one outdoor unit, the wiring and one day of work', 'painting or drywall repair', 412500, date('now','-6 days'), date('now','+24 days'), 'open', 1, date('now','-1 day')),
 ('EST-2047', 3, 'replacing a 50 gallon water heater', 'the new water heater, taking away the old one and the permit', 'moving the gas line', 218000, date('now','-4 days'), date('now','+26 days'), 'open', 0, date('now','-1 day')),
 ('EST-2049', 4, 'cleaning and sealing the ducts', 'cleaning all vents, sealing the main joints and an airflow test', 'replacing damaged ducts', 97500, date('now','-9 days'), date('now','+21 days'), 'open', 2, date('now','-1 day')),
 ('EST-2052', 5, 'replacing the air conditioner', 'the new outdoor unit, the indoor coil and the permit', 'a new electrical panel', 759000, date('now','-3 days'), date('now','+27 days'), 'open', 0, date('now','+4 days')),
 ('EST-2053', 6, 'a yearly maintenance plan', 'two visits a year and priority booking', 'parts', 28900, date('now','-8 days'), date('now','+22 days'), 'stopped', 0, NULL),
 ('EST-2038', 7, 'repairing the boiler', 'a new pump and the labor', 'new radiators', 143000, date('now','-20 days'), date('now','+10 days'), 'accepted', 1, NULL);
