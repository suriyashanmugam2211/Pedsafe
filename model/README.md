# PedSafely Custom ML Model Directory

Place your trained Random Forest model artifact here:

```
model/PedSafely_Final_Model.pkl
```

The model must be serialised with **Joblib** (`joblib.load`) and accept the following **8 engineered features in exact order**:

1. `vehicle_count`
2. `avg_speed`
3. `max_speed`
4. `min_speed`
5. `avg_direction`
6. `direction_negative`
7. `direction_positive`
8. `direction_unknown`

Class mapping:

- `0` — Outside safe interval
- `1` — Inside safe interval

> **Limitation**: This classifier uses dataset-derived traffic features and provisional safe-interval labels. It is not a validated collision prediction model and must never be used to guarantee safe crossing.
