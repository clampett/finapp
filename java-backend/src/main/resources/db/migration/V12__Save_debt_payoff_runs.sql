-- Extended saved simulations to deterministic repayment snapshots without changing existing wealth runs.
ALTER TABLE simulation_run_snapshots DROP CONSTRAINT IF EXISTS simulation_run_snapshots_kind_check;
ALTER TABLE simulation_run_snapshots ADD CONSTRAINT simulation_run_snapshots_kind_check CHECK (kind IN ('monte_carlo', 'markov', 'debt'));
