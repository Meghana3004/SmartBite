from datetime import date

import lightgbm as lgb
import pandas as pd
from fastapi import FastAPI, Query

from features import ITEMS, featurise

app = FastAPI(title="SmartBite forecast")
model = lgb.Booster(model_file="model.txt")


@app.get("/forecast")
def forecast(date: date, item: list[str] = Query(...)) -> dict[str, int]:
    known = [name for name in item if name in ITEMS]  # no guesses for unseen items
    if not known:
        return {}
    frame = pd.DataFrame({"date": [date.isoformat()] * len(known), "item": known})
    return {name: round(float(value)) for name, value in zip(known, model.predict(featurise(frame)))}
