"""Trains on SYNTHETIC orders. The scores show the pipeline works, not real-world accuracy."""
import json
from datetime import date, timedelta

import lightgbm as lgb
import numpy as np
import pandas as pd
from sklearn.metrics import mean_absolute_error

from features import ITEMS, featurise

BASE = dict(zip(ITEMS, [45, 38, 25, 22, 18, 20]))
WEEKDAY = [1.0, 1.1, 1.15, 1.05, 0.85, 0.3, 0.2]


def synthetic_orders(days: int = 540, seed: int = 7) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    rows = []
    for offset in range(days):
        day = date(2025, 1, 1) + timedelta(days=offset)
        for item in ITEMS:
            season = 1.0
            if item == "Curd Rice" and day.month in (3, 4, 5):
                season = 1.5  # summer
            mean = BASE[item] * WEEKDAY[day.weekday()] * season
            rows.append({"date": day.isoformat(), "item": item, "quantity": int(rng.poisson(mean))})
    return pd.DataFrame(rows)


def main() -> None:
    data = synthetic_orders()
    data["last_week"] = data.groupby("item")["quantity"].shift(7)

    # Split by time: a random split would let the model see the future.
    cutoff = sorted(data["date"].unique())[-60]
    train, test = data[data["date"] < cutoff], data[data["date"] >= cutoff]

    model = lgb.train(
        {"objective": "poisson", "learning_rate": 0.05, "num_leaves": 15, "min_data_in_leaf": 10,
         "verbosity": -1, "seed": 7},
        lgb.Dataset(featurise(train), train["quantity"]),
        num_boost_round=300,
    )
    metrics = {
        "model_mae": round(mean_absolute_error(test["quantity"], model.predict(featurise(test))), 2),
        "same_day_last_week_mae": round(mean_absolute_error(test["quantity"], test["last_week"]), 2),
        "test_days": 60,
        "data": "synthetic",
    }
    model.save_model("model.txt")
    with open("metrics.json", "w") as f:
        json.dump(metrics, f, indent=2)
    print(metrics)


if __name__ == "__main__":
    main()
