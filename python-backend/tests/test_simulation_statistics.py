import unittest
from app.simulation_statistics import target_sampling_interval
from app.routers.simulate import SimulationRequest, run_simulation


class SamplingAndConservationTests(unittest.TestCase):
    def test_wilson_interval_retained_uncertainty_at_the_boundaries(self):
        low, high = target_sampling_interval(0, 1000)
        self.assertAlmostEqual(low, 0)
        self.assertGreater(high, 0)
        self.assertLess(high, 0.004)
        self.assertAlmostEqual(target_sampling_interval(1000, 1000)[0], 1 - high)
        center = target_sampling_interval(500, 1000)
        self.assertAlmostEqual(center[0], 0.4690696, places=6)
        self.assertAlmostEqual(center[1], 0.5309304, places=6)

    def test_invalid_sample_sizes_were_rejected(self):
        for successes, size in [(0, 0), (-1, 10), (11, 10)]:
            with self.assertRaises(ValueError):
                target_sampling_interval(successes, size)

    def test_zero_return_cashflows_conserved_wealth_at_multiple_horizons(self):
        for years in (1, 10, 30, 50):
            result = run_simulation(
                SimulationRequest(
                    nodes=[
                        dict(id="cash", name="Cash", type="CHECKING", balance=5000),
                        dict(id="pay", name="Pay", type="INCOME", balance=2000),
                        dict(id="bills", name="Bills", type="EXPENSE", balance=1000),
                    ],
                    sim_type="monte_carlo",
                    market_source="manual",
                    annual_return=0,
                    annual_volatility=0,
                    investment_rate=100,
                    inflation_rate=0,
                    years=years,
                )
            )
            # Reconciled final wealth with the opening balance and every monthly contribution.
            final = result["monte_carlo"][-1]
            self.assertAlmostEqual(final["p50"], 5000 + 1000 * 12 * years)
            self.assertEqual(final["p10"], final["p90"])
            self.assertEqual(result["summary"]["simulation_paths"], 1000)
            self.assertAlmostEqual(sum(b["share"] for b in result["ending_distribution"]), 1)

    def test_deterministic_compounding_and_inflation_were_applied_separately(self):
        result = run_simulation(
            SimulationRequest(
                nodes=[dict(id="invest", name="Investments", type="INVESTMENT", balance=10000)],
                sim_type="monte_carlo",
                market_source="manual",
                annual_return=0.06,
                annual_volatility=0,
                annual_fee=0.01,
                inflation_rate=0.025,
                years=10,
            )
        )
        expected = 10000 * (1.06 * 0.99 / 1.025) ** 10
        self.assertAlmostEqual(result["monte_carlo"][-1]["p50"], expected, places=5)
