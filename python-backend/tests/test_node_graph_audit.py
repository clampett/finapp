"""Checked Node Graph calculations against accounting identities and independent closed forms."""

import csv
import json
import math
from decimal import Decimal
from pathlib import Path

import numpy as np
import pytest

from app.routers.simulate import SimulationRequest, run_simulation


def request(nodes, mode="monte_carlo", **changes):
    return SimulationRequest(
        **{
            "nodes": nodes,
            "sim_type": mode,
            "years": 1,
            "annual_return": 0,
            "annual_volatility": 0,
            "borrowing_apr": 0,
            "investment_rate": 0,
            **changes,
        }
    )


def node(key, kind, balance, **changes):
    return {"id": key, "name": key, "type": kind, "balance": balance, **changes}


@pytest.mark.parametrize("mode", ["monte_carlo", "markov"])
@pytest.mark.parametrize("kind", ["CHECKING", "SAVINGS"])
def test_overdrafts_could_not_change_yield_on_positive_reserves(mode, kind):
    result = run_simulation(
        request(
            [
                node("positive", kind, 1000, apr=4),
                node("overdrawn", kind, -500, apr=90),
            ],
            mode,
            borrowing_apr=0.12,
        )
    )
    # Compared with separately compounded reserves and nominal monthly overdraft interest.
    expected = 1000 * 1.04 - 500 * 1.01**12
    assert result[mode][-1]["p50"] == pytest.approx(expected)
    json.dumps(result, allow_nan=False)


@pytest.mark.parametrize("mode", ["monte_carlo", "markov"])
def test_unlinked_debt_schedules_were_paid_even_without_a_modeled_loan(mode):
    result = run_simulation(
        request(
            [node("pay", "INCOME", 1000)],
            mode,
            recurring_transactions=[
                {
                    "id": "external",
                    "kind": "expense",
                    "amount": 100,
                    "category_name": "Debt",
                    "description": "Unlinked payment",
                }
            ],
        )
    )
    assert result["metrics"]["monthly_surplus"] == 900
    assert result[mode][-1]["p50"] == pytest.approx(10800)
    assert result["yearly_cashflow"][0]["debt_payments"] == 1200


def test_external_debt_payment_did_not_inflate_the_budget_paid_to_selected_loans():
    result = run_simulation(
        request(
            [
                node("pay", "INCOME", 1000),
                node("loan", "DEBT", 5000, min_payment=100),
            ],
            "debt",
            investment_rate=100,
            recurring_transactions=[
                {
                    "kind": "expense",
                    "amount": 100,
                    "category_name": "Debt",
                    "description": "Other loan",
                }
            ],
        )
    )
    for strategy in ("avalanche", "snowball"):
        assert result["debt_summary"][strategy]["monthly_budget"] == 900
        assert result["debt"][strategy][1]["loan"] == 4100


def sample_groups():
    path = (
        Path(__file__).resolve().parents[2] / "frontend/static/finapp-cash-flow-groups-sample.csv"
    )
    groups = {}
    with path.open(encoding="utf-8", newline="") as stream:
        for index, row in enumerate(csv.DictReader(stream)):
            item = node(
                str(index),
                row["Type"],
                float(row["Amount"]),
                apr=float(row["APR"]),
                frequency=row["Frequency"],
            )
            if row["Type"] == "DEBT":
                item["min_payment"] = float(row["MinPayment"])
            groups.setdefault(row["Scenario"], []).append(item)
    return groups


def zero_yield_expected(nodes, years, tax=0.2, income_growth=0, expense_growth=0):
    # Derived net worth from external income, spending, and exact loan interest;
    # principal payments and transfers cancelled from the identity regardless of allocation.
    decimal = lambda value: Decimal(str(value))

    # Converted recurring sample rows independently into the simulator's cent-rounded monthly planning amounts.
    def monthly(n):
        factors = {
            "monthly": Decimal(1),
            "weekly": Decimal(52) / 12,
            "quarterly": Decimal(1) / 3,
            "yearly": Decimal(1) / 12,
        }
        return (decimal(n["balance"]) * factors[n.get("frequency", "monthly")]).quantize(
            Decimal("0.01")
        )

    income = sum((monthly(n) for n in nodes if n["type"] == "INCOME"), Decimal(0))
    expenses = sum((monthly(n) for n in nodes if n["type"] == "EXPENSE"), Decimal(0))
    wealth = sum(
        (
            decimal(n["balance"])
            for n in nodes
            if n["type"] in ("CHECKING", "SAVINGS", "INVESTMENT", "ASSET")
        ),
        Decimal(0),
    )
    loans = [
        [
            decimal(n["balance"]),
            decimal(n.get("apr", 0)) / 1200,
            decimal(n.get("min_payment", n["balance"] * 0.02)),
        ]
        for n in nodes
        if n["type"] == "DEBT"
    ]
    wealth -= sum((loan[0] for loan in loans), Decimal(0))
    results = [float(wealth)]
    for month in range(years * 12):
        interest = Decimal(0)
        for loan in loans:
            accrued = loan[0] * loan[1]
            loan[0] = max(Decimal(0), loan[0] + accrued - min(loan[2], loan[0] + accrued))
            interest += accrued
        year = month // 12
        wealth += income * (1 + decimal(income_growth)) ** year * (1 - decimal(tax))
        wealth -= expenses * (1 + decimal(expense_growth)) ** year + interest
        if month % 12 == 11:
            results.append(float(wealth))
    return results


@pytest.mark.parametrize("name", list(sample_groups()))
@pytest.mark.parametrize("mode", ["monte_carlo", "markov"])
@pytest.mark.parametrize("years", [1, 10, 50])
def test_every_sample_group_conserved_wealth_against_an_independent_ledger(name, mode, years):
    nodes = [
        {**item, "apr": item["apr"] if item["type"] == "DEBT" else 0}
        for item in sample_groups()[name]
    ]
    result = run_simulation(
        request(nodes, mode, years=years, income_basis="gross", tax_rate=0.2, investment_rate=67)
    )
    expected = zero_yield_expected(nodes, years)
    for point, amount in zip(result[mode], expected, strict=True):
        assert point["p50"] == pytest.approx(amount, abs=0.02)
        assert point["p10"] == pytest.approx(amount, abs=0.02)
        assert point["p90"] == pytest.approx(amount, abs=0.02)
    json.dumps(result, allow_nan=False)


@pytest.mark.parametrize("mode", ["monte_carlo", "markov"])
@pytest.mark.parametrize(
    "kinds",
    [("INCOME",), ("DEBT",), ("CHECKING", "DEBT"), ("INVESTMENT", "SAVINGS"), ("EXPENSE", "DEBT")],
)
def test_partial_selections_kept_only_their_own_balances_and_flows(mode, kinds):
    nodes = [
        {**n, "apr": n["apr"] if n["type"] == "DEBT" else 0}
        for n in sample_groups()["Baseline scenario"]
        if n["type"] in kinds
    ]
    result = run_simulation(request(nodes, mode, years=5, income_basis="gross", tax_rate=0.2))
    assert result[mode][-1]["p50"] == pytest.approx(zero_yield_expected(nodes, 5)[-1], abs=0.02)


@pytest.mark.parametrize("mode", ["monte_carlo", "markov"])
@pytest.mark.parametrize("years", [1, 5, 30, 50])
def test_combined_sample_matched_the_sum_of_accounting_values(mode, years):
    nodes = [
        {**n, "apr": n["apr"] if n["type"] == "DEBT" else 0}
        for group in sample_groups().values()
        for n in group
    ]
    result = run_simulation(
        request(
            nodes,
            mode,
            years=years,
            income_basis="gross",
            tax_rate=0.2,
            income_growth=0.025,
            expense_growth=0.025,
        )
    )
    expected = zero_yield_expected(nodes, years, income_growth=0.025, expense_growth=0.025)
    assert result[mode][-1]["p50"] == pytest.approx(expected[-1], abs=0.03)


@pytest.mark.parametrize("budget", [0, 5, 100, 150, 2000])
def test_single_loan_amortization_matched_the_closed_form(budget):
    principal, rate = 1000, 0.01
    result = run_simulation(
        request(
            [
                node("pay", "INCOME", budget),
                node("loan", "DEBT", principal, apr=12, min_payment=budget),
            ],
            "debt",
        )
    )
    for strategy in ("avalanche", "snowball"):
        rows = result["debt"][strategy]
        for row in rows:
            month = row["month"]
            payment = min(budget, principal * (1 + rate))
            expected = max(
                0, principal * (1 + rate) ** month - payment * ((1 + rate) ** month - 1) / rate
            )
            assert row["loan"] == pytest.approx(expected, abs=0.006)


@pytest.mark.parametrize("strategy", ["avalanche", "snowball"])
def test_zero_interest_payoff_matched_principal_divided_by_affordable_budget(strategy):
    result = run_simulation(
        request(
            [
                node("pay", "INCOME", 400),
                node("a", "DEBT", 1000, min_payment=50),
                node("b", "DEBT", 2000, min_payment=50),
            ],
            "debt",
            investment_rate=100,
        )
    )
    assert result["debt_summary"][strategy]["months"] == math.ceil(3000 / 400)
    assert result["debt_summary"][strategy]["total_interest"] == 0
    for row in result["debt"][strategy]:
        assert row["a"] + row["b"] == pytest.approx(max(0, 3000 - 400 * row["month"]))


def test_seeded_random_cashflows_conserved_wealth_with_shortfalls_and_overdrafts():
    rng = np.random.default_rng(507)
    for _ in range(40):
        nodes = [
            node("pay", "INCOME", int(rng.integers(0, 6000))),
            node("costs", "EXPENSE", int(rng.integers(0, 7000))),
            node("cash", "CHECKING", int(rng.integers(-2000, 10000))),
            node("invest", "INVESTMENT", int(rng.integers(0, 10000))),
            node(
                "loan",
                "DEBT",
                int(rng.integers(0, 20000)),
                apr=int(rng.integers(0, 30)),
                min_payment=int(rng.integers(0, 700)),
            ),
        ]
        years = int(rng.choice([1, 5, 10, 30, 50]))
        mode = str(rng.choice(["monte_carlo", "markov"]))
        result = run_simulation(
            request(nodes, mode, years=years, income_basis="gross", tax_rate=0.2)
        )
        assert result[mode][-1]["p50"] == pytest.approx(
            zero_yield_expected(nodes, years)[-1], abs=0.1
        )


@pytest.mark.parametrize("mode", ["monte_carlo", "markov"])
def test_extreme_supported_inputs_remained_finite_and_percentiles_ordered(mode):
    result = run_simulation(
        request(
            [
                node("cash", "CHECKING", 1e12, apr=100),
                node("overdraft", "CHECKING", -1e12 + 1, apr=0),
                node("loan", "DEBT", 1e12, apr=100, min_payment=0),
                node("stock", "INVESTMENT", 1e12),
            ],
            mode,
            years=50,
            annual_return=0.5,
            annual_volatility=1,
            borrowing_apr=1,
            inflation_rate=0.25,
        )
    )
    json.dumps(result, allow_nan=False)
    for point in result[mode]:
        assert point["p10"] <= point["p50"] <= point["p90"]
    assert sum(item["count"] for item in result["ending_distribution"]) == 1000


@pytest.mark.parametrize("name", list(sample_groups()))
def test_sample_debt_budgets_and_first_month_conserved_loan_principal(name):
    nodes = sample_groups()[name]
    result = run_simulation(
        request(nodes, "debt", years=50, investment_rate=100, income_basis="gross", tax_rate=0.2)
    )
    loans = [n for n in nodes if n["type"] == "DEBT" and n["balance"] > 0]
    principal = sum(n["balance"] for n in loans)
    first_due = sum(n["balance"] * (1 + n["apr"] / 1200) for n in loans)
    affordable = max(
        0, result["metrics"]["take_home_income"] - result["metrics"]["monthly_expenses"]
    )
    for strategy in ("avalanche", "snowball"):
        rows = result["debt"][strategy]
        summary = result["debt_summary"][strategy]
        assert summary["monthly_budget"] == pytest.approx(affordable)
        assert sum(rows[0].get(n["id"], 0) for n in loans) == pytest.approx(principal)
        if loans:
            assert sum(rows[1].get(n["id"], 0) for n in loans) == pytest.approx(
                max(0, first_due - affordable), abs=0.02
            )
            assert summary["paid_off"] == (affordable > 0)


def test_debt_priorities_followed_highest_rate_and_smallest_balance():
    result = run_simulation(
        request(
            [
                node("pay", "INCOME", 800),
                node("small", "DEBT", 500, apr=6, min_payment=20),
                node("costly", "DEBT", 5000, apr=30, min_payment=100),
            ],
            "debt",
            years=50,
            investment_rate=50,
        )
    )
    assert result["debt"]["avalanche"][1]["small"] == 482.5
    assert result["debt"]["avalanche"][1]["costly"] == 4685
    assert result["debt"]["snowball"][1]["small"] == 142.5
    assert result["debt"]["snowball"][1]["costly"] == 5025
    assert (
        result["debt_summary"]["avalanche"]["total_interest"]
        <= result["debt_summary"]["snowball"]["total_interest"]
    )


@pytest.mark.parametrize("mode", ["monte_carlo", "markov"])
def test_stochastic_paths_repeated_and_probability_targets_were_monotonic(mode):
    nodes = [node("fund", "INVESTMENT", 10000), node("pay", "INCOME", 100)]
    low = run_simulation(
        request(
            nodes,
            mode,
            years=10,
            annual_return=0.07,
            annual_volatility=0.2,
            investment_rate=100,
            target=10000,
        )
    )
    high = run_simulation(
        request(
            nodes,
            mode,
            years=10,
            annual_return=0.07,
            annual_volatility=0.2,
            investment_rate=100,
            target=100000,
        )
    )
    assert low[mode] == high[mode]
    assert 0 <= high["summary"]["probability_target"] <= low["summary"]["probability_target"] <= 1
    for point in low[mode]:
        assert point["p10"] <= point["p50"] <= point["p90"]
    assert sum(item["share"] for item in low["ending_distribution"]) == pytest.approx(1)


@pytest.mark.parametrize("mode", ["monte_carlo", "markov", "debt"])
def test_full_workspace_capacity_ran_at_the_longest_supported_horizon(mode):
    kinds = ["INCOME", "CHECKING", "SAVINGS", "INVESTMENT", "EXPENSE", "DEBT"]
    nodes = [node(str(i), kinds[i % len(kinds)], 1000, apr=5, min_payment=20) for i in range(200)]
    # Constructed distinct internal routes at the real workspace boundary without exceeding per-route bounds.
    pairs = [(str(i), str(j)) for i in range(200) for j in range(200) if i != j][:500]
    edges = [
        {"source": source, "target": target, "monthly_fixed_flow": 0} for source, target in pairs
    ]
    result = run_simulation(
        request(nodes, mode, years=50, edges=edges, annual_return=0.07, annual_volatility=0.2)
    )
    assert result["status"] == "success"
    json.dumps(result, allow_nan=False)
    if mode == "debt":
        for strategy in ("avalanche", "snowball"):
            assert all(
                row.get(n["id"], 0) >= 0
                for row in result["debt"][strategy]
                for n in nodes
                if n["type"] == "DEBT"
            )
    else:
        assert len(result[mode]) == 51
        assert all(row["p10"] <= row["p50"] <= row["p90"] for row in result[mode])


@pytest.mark.parametrize("allocation", [50, 100])
def test_showcase_debt_priorities_produced_distinct_interest_and_paths(allocation):
    result = run_simulation(
        request(
            sample_groups()["Debt strategy showdown"],
            "debt",
            years=30,
            investment_rate=allocation,
            income_basis="gross",
            tax_rate=0.2,
        )
    )
    assert (
        result["debt_summary"]["avalanche"]["total_interest"]
        < result["debt_summary"]["snowball"]["total_interest"]
    )
    assert result["debt"]["avalanche"] != result["debt"]["snowball"]


@pytest.mark.parametrize(
    "allocation,months,interest",
    [(50, (46, 47), (4794.02, 5413.39)), (100, (35, 36), (3373.73, 3890.15))],
)
def test_showcase_walkthrough_matched_documented_debt_outcomes(allocation, months, interest):
    result = run_simulation(
        request(
            sample_groups()["Debt strategy showdown"],
            "debt",
            years=30,
            investment_rate=allocation,
            income_basis="gross",
            tax_rate=0.2,
        )
    )
    for i, strategy in enumerate(("avalanche", "snowball")):
        assert result["debt_summary"][strategy]["months"] == months[i]
        assert result["debt_summary"][strategy]["total_interest"] == pytest.approx(
            interest[i], abs=0.005
        )


@pytest.mark.parametrize("frequency,interval,expected", [("monthly", 2, 0.02), ("yearly", 1, 0.01), ("weekly", 1, 0.39)])
def test_monthly_equivalents_used_the_same_half_cent_rule_as_the_browser(frequency, interval, expected):
    from app.cashflow import recurring_to_monthly
    amount = 0.03 if frequency == "monthly" else 0.06 if frequency == "yearly" else 0.09
    assert recurring_to_monthly(amount, frequency, interval) == expected
