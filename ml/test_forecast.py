from fastapi.testclient import TestClient

from main import app

client = TestClient(app)


def test_weekend_demand_is_lower_and_unknown_items_are_skipped():
    def ask(day):
        return client.get("/forecast", params={"date": day, "item": ["Idli Sambar", "Pizza"]}).json()

    monday, sunday = ask("2026-12-28"), ask("2026-12-27")
    assert "Pizza" not in monday
    assert monday["Idli Sambar"] > sunday["Idli Sambar"]
