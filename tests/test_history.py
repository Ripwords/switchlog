import unittest
from unittest.mock import AsyncMock, patch

from public.switchlog_history import extract, reports


class CalendarReports(unittest.IsolatedAsyncioTestCase):
    async def test_request_month_outside_catalog(self):
        api = AsyncMock()
        api.async_get_device_monthly_summary.return_value = {"json": {"summary": {"players": []}}}
        self.assertEqual(await reports(api, "console", "2025-11"), ([{"players": []}], []))
        api.async_get_device_monthly_summary.assert_awaited_once_with("console", 2025, 11)
        api.async_get_device_monthly_summaries.assert_not_called()
        api.async_get_device_daily_summaries.assert_not_called()

    async def test_selects_only_requested_players_game_minutes(self):
        app_id = "0100000000000001"
        meta = {"applicationId": app_id, "title": "Lake"}
        month = {"players": [
            {"profile": {"playerId": "other"}, "summary": {
                "dailyStats": [{"date": "2025-09-08", "games": {app_id: {"totalTime": 80}}}]
            }},
            {"profile": {"playerId": "mine", "nickname": "Private"}, "summary": {
                "dailyStats": [{"date": "2025-09-01", "totalTime": 110,
                                "games": {app_id: {"totalTime": 25}}}],
                "ranking": [{"stat": {"meta": meta}}]
            }}
        ]}
        players = [{"profile": {"playerId": "mine"}, "playingTime": 90,
                    "playedGames": [{"meta": meta, "playingTime": 45}]}]
        daily = [{"date": "2025-09-01", "players": players},
                 {"date": "2025-10-01", "players": players},
                 {"date": "2025-10-02", "players": players, "result": "CALCULATING"}]
        api = AsyncMock()
        api.async_get_device_monthly_summaries.return_value = {"json": {"available": [{"year": 2025, "month": 9}]}}
        api.async_get_device_monthly_summary.return_value = {"json": {"summary": month}}
        api.async_get_device_daily_summaries.return_value = {"json": {"dailySummaries": daily}}
        with patch("asyncio.sleep", new_callable=AsyncMock):
            monthly, days = await reports(api, "selected-console")
        api.async_get_device_monthly_summary.assert_awaited_once_with("selected-console", 2025, 9)
        self.assertEqual(extract(monthly, days, "mine"), [
            {"date": "2025-09-01", "applicationId": app_id, "title": "Lake", "minutes": 25},
            {"date": "2025-10-01", "applicationId": app_id, "title": "Lake", "minutes": 45},
        ])
        self.assertEqual(extract(monthly, days, "unknown"), [])


if __name__ == "__main__":
    unittest.main()
