"""Shared monthly budget rules, separated from stochastic investment returns."""

from dataclasses import dataclass
import math

import numpy as np


def monthly_cents(amount: float) -> float:
    # Matched the browser's positive-amount Math.round rule, including exact half-cent ties.
    # Python's default round used ties-to-even and could disagree with displayed monthly budgets.
    return math.floor(amount * 100 + 0.5) / 100


def recurring_to_monthly(
    amount: float, frequency: str | None = "monthly", interval_count: int | None = 1
) -> float:
    count = max(1, interval_count or 1)
    base = float(amount or 0.0)
    if base <= 0:
        return 0.0
    freq = (frequency or "monthly").lower()
    if freq == "daily":
        return monthly_cents((base * 365) / (12 * count))
    elif freq == "weekly":
        return monthly_cents((base * 52) / (12 * count))
    elif freq == "biweekly":
        return monthly_cents((base * 26) / (12 * count))
    elif freq == "monthly":
        return monthly_cents(base / count)
    elif freq == "quarterly":
        return monthly_cents((base * 4) / (12 * count))
    elif freq == "semiannual":
        return monthly_cents((base * 2) / (12 * count))
    elif freq in ("yearly", "annual"):
        return monthly_cents(base / (12 * count))
    return monthly_cents(base / count)


def node_monthly_amount(node) -> float:
    val = float(
        getattr(node, "balance", 0.0)
        if hasattr(node, "balance")
        else node.get("balance", 0.0)
        if isinstance(node, dict)
        else 0.0
    )
    freq = (
        getattr(node, "frequency", None)
        if hasattr(node, "frequency")
        else (node.get("frequency") if isinstance(node, dict) else None)
    )
    interval = (
        getattr(node, "interval_count", 1)
        if hasattr(node, "interval_count")
        else (node.get("interval_count", 1) if isinstance(node, dict) else 1)
    )
    return recurring_to_monthly(val, freq, interval)


def expense_total(nodes, edges, income_basis, tax_rate):
    # Replaced an expense's default monthly amount with its funded-route plan;
    # based percentage expense routes on starting household take-home income.
    by_id = {node.id if hasattr(node, "id") else node["id"]: node for node in nodes}
    income = sum(
        node_monthly_amount(node)
        for node in nodes
        if (getattr(node, "type", "") if hasattr(node, "type") else node.get("type", "")).upper()
        == "INCOME"
    )
    take_home = income * (1 - tax_rate if income_basis == "gross" else 1)
    total = 0.0
    for node in nodes:
        ntype = (
            getattr(node, "type", "") if hasattr(node, "type") else node.get("type", "")
        ).upper()
        nid = getattr(node, "id", "") if hasattr(node, "id") else node.get("id", "")
        if ntype != "EXPENSE":
            continue
        routes = [
            edge
            for edge in edges
            if (edge.target if hasattr(edge, "target") else edge["target"]) == nid
            and (
                getattr(by_id[edge.source if hasattr(edge, "source") else edge["source"]], "type", "")
                if hasattr(by_id[edge.source if hasattr(edge, "source") else edge["source"]], "type")
                else by_id[edge.source if hasattr(edge, "source") else edge["source"]].get(
                    "type", ""
                )
            ).upper()
            in ("INCOME", "CHECKING")
        ]
        total += (
            sum(
                (
                    (
                        edge.monthly_fixed_flow
                        if hasattr(edge, "monthly_fixed_flow")
                        else edge.get("monthly_fixed_flow")
                    )
                    if (
                        edge.monthly_fixed_flow
                        if hasattr(edge, "monthly_fixed_flow")
                        else edge.get("monthly_fixed_flow")
                    )
                    is not None
                    else take_home
                    * (
                        edge.percentage_flow
                        if hasattr(edge, "percentage_flow")
                        else edge.get("percentage_flow", 0.0)
                    )
                    / 100
                )
                for edge in routes
            )
            if routes
            else node_monthly_amount(node)
        )
    return total


@dataclass(frozen=True)
class SavingPlan:
    investment_fixed: float = 0
    savings_fixed: float = 0
    investment_percent: float = 0
    savings_percent: float = 0

    def allocate(self, available, investment_rate):
        # Funded only affordable transfers, with fixed commitments first and
        # percentage routes based on the surplus left after those fixed transfers.
        available = np.maximum(0.0, available)
        fixed = self.investment_fixed + self.savings_fixed
        fixed_scale = np.minimum(1.0, available / fixed) if fixed else np.zeros_like(available)
        planned_investment = self.investment_fixed * fixed_scale
        planned_savings = self.savings_fixed * fixed_scale
        remainder = np.maximum(0.0, available - planned_investment - planned_savings)
        percentage = self.investment_percent + self.savings_percent
        percent_scale = 1 / max(100.0, percentage)
        planned_investment += remainder * self.investment_percent * percent_scale
        planned_savings += remainder * self.savings_percent * percent_scale
        unassigned = np.maximum(0.0, available - planned_investment - planned_savings)
        extra_investment = unassigned * investment_rate / 100
        return {
            "planned_investment": planned_investment,
            "planned_savings": planned_savings,
            "unassigned": unassigned,
            "investment": planned_investment + extra_investment,
            "cash": planned_savings + unassigned - extra_investment,
        }


def saving_plan(nodes, edges):
    # Counted new allocations from income/checking only; salary-to-checking and
    # account balances were not counted again as additional income or expenses.
    by_id = {n.id: n for n in nodes}
    amounts = dict(
        investment_fixed=0.0, savings_fixed=0.0, investment_percent=0.0, savings_percent=0.0
    )
    for edge in edges:
        source, target = by_id[edge.source], by_id[edge.target]
        if source.type not in ("INCOME", "CHECKING") or target.type not in (
            "INVESTMENT",
            "SAVINGS",
        ):
            continue
        prefix = "investment" if target.type == "INVESTMENT" else "savings"
        if edge.monthly_fixed_flow is not None:
            amounts[f"{prefix}_fixed"] += edge.monthly_fixed_flow
        else:
            amounts[f"{prefix}_percent"] += edge.percentage_flow
    return SavingPlan(**amounts)


def monthly_budget(income, expenses, debt_payment, income_basis, tax_rate, plan, investment_rate):
    # Applied an explicit effective tax estimate only to gross pay. Transfers
    # between owned accounts reduced unassigned money, not household net worth.
    taxes = income * tax_rate if income_basis == "gross" else 0.0
    take_home = income - taxes
    surplus = take_home - expenses - debt_payment
    allocated = plan.allocate(surplus, investment_rate)
    return {
        "monthly_income": income,
        "monthly_taxes": taxes,
        "take_home_income": take_home,
        "monthly_expenses": expenses,
        "minimum_debt_payments": debt_payment,
        "monthly_surplus": surplus,
        "planned_investment": float(allocated["planned_investment"]),
        "planned_savings": float(allocated["planned_savings"]),
        "unassigned_surplus": float(allocated["unassigned"]) if surplus > 0 else surplus,
        "monthly_contribution": float(allocated["investment"]),
        "monthly_cash_saving": float(allocated["cash"]),
        "income_basis": income_basis,
        "effective_tax_rate": tax_rate if income_basis == "gross" else 0,
    }
