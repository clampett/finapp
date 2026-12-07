-- Accommodated multi-loan 50-year monthly debt payoff schedules while keeping saved results bounded.
ALTER TABLE simulation_run_snapshots DROP CONSTRAINT IF EXISTS simulation_run_snapshots_result_json_check;
ALTER TABLE simulation_run_snapshots ADD CONSTRAINT simulation_run_snapshots_result_json_check CHECK (octet_length(result_json) <= 8388608);
