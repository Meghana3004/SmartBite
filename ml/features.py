from datetime import date

import pandas as pd

ITEMS = ["Idli Sambar", "Masala Dosa", "Curd Rice", "Paneer Roll", "Chicken Sandwich", "Egg Roll"]
FEATURES = ["item", "weekday", "month"]


def featurise(frame: pd.DataFrame) -> pd.DataFrame:
    when = pd.to_datetime(frame["date"])
    return pd.DataFrame(
        {
            "item": pd.Categorical(frame["item"], categories=ITEMS),
            "weekday": when.dt.weekday,
            "month": when.dt.month,
        },
        index=frame.index,
    )
