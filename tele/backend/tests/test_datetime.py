from datetime import datetime, timezone
import unittest

from app.utils.datetime import as_slot_datetime, as_utc_datetime, as_vietnam_datetime


class DateTimeNormalizationTests(unittest.TestCase):
    def test_naive_slot_time_is_interpreted_as_vietnam_time(self):
        value = datetime(2026, 9, 24, 8)

        self.assertEqual(as_slot_datetime(value), value)
        self.assertEqual(as_utc_datetime(value), datetime(2026, 9, 24, 1, tzinfo=timezone.utc))
        self.assertEqual(as_vietnam_datetime(value).hour, 8)

    def test_utc_appointment_is_displayed_as_vietnam_time(self):
        value = datetime(2026, 9, 24, 1, tzinfo=timezone.utc)

        self.assertEqual(as_vietnam_datetime(value).hour, 8)

    def test_offset_input_matches_the_same_local_slot(self):
        value = datetime.fromisoformat("2026-09-24T08:00:00+07:00")

        self.assertEqual(as_slot_datetime(value), datetime(2026, 9, 24, 8))
        self.assertEqual(as_utc_datetime(value), datetime(2026, 9, 24, 1, tzinfo=timezone.utc))


if __name__ == "__main__":
    unittest.main()
