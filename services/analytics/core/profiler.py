import math
import time
from typing import Any, Dict, List, Optional
import numpy as np
import pandas as pd

from core.models import (
    ColumnDefinition,
    ColumnProfile,
    HistogramResult,
    NumericMetrics,
    ProfileRequest,
    ProfileResponse,
)

NUMERIC_TYPE_STRINGS = {
    "numeric", "number", "integer", "int", "float", "double", "decimal",
    "real", "bigint", "smallint", "tinyint", "money"
}

def is_numeric_type(dtype: str) -> bool:
    """Determine whether column data type should be evaluated as numerical."""
    return dtype.strip().lower() in NUMERIC_TYPE_STRINGS

def safe_float(val: Any) -> Optional[float]:
    """
    Safely cast value to float, ensuring NaN, Infinity, and -Infinity become None (null in JSON).
    """
    if val is None:
        return None
    try:
        f = float(val)
        if math.isnan(f) or math.isinf(f):
            return None
        return round(f, 6)
    except (ValueError, TypeError):
        return None

def compute_column_numeric_metrics(
    series: pd.Series,
    detect_outliers: bool = True,
    outlier_multiplier: float = 1.5,
    num_bins: int = 10
) -> Optional[NumericMetrics]:
    """
    Calculate deterministic numerical metrics using pandas and NumPy.
    Adheres strictly to sample statistics conventions (ddof=1) to match PostgreSQL and DataPilot.
    """
    # Coerce to numeric, converting invalid strings/symbols to NaN
    num_series = pd.to_numeric(series, errors="coerce")
    valid_series = num_series.dropna()
    valid_series = valid_series[np.isfinite(valid_series)]

    n_total = len(series)
    n_valid = len(valid_series)
    n_null = n_total - n_valid

    if n_valid == 0:
        return NumericMetrics(
            count=n_total,
            nonNullCount=0,
            nullCount=n_total,
            mean=None,
            median=None,
            stdDev=None,
            variance=None,
            min=None,
            max=None,
            q25=None,
            q75=None,
            iqr=None,
            skewness=None,
            kurtosis=None,
            outlierCount=0,
            lowerOutlierBound=None,
            upperOutlierBound=None,
            histogram=None,
        )

    min_val = safe_float(valid_series.min())
    max_val = safe_float(valid_series.max())
    mean_val = safe_float(valid_series.mean())
    median_val = safe_float(valid_series.median())

    # Sample standard deviation & variance with ddof=1 (unbiased Bessel correction)
    if n_valid >= 2:
        std_val = safe_float(valid_series.std(ddof=1))
        var_val = safe_float(valid_series.var(ddof=1))
    else:
        std_val = None
        var_val = None

    # Quartiles using linear percentile interpolation
    q25 = safe_float(valid_series.quantile(0.25, interpolation="linear"))
    q75 = safe_float(valid_series.quantile(0.75, interpolation="linear"))

    if q25 is not None and q75 is not None:
        iqr_val = safe_float(q75 - q25)
    else:
        iqr_val = None

    # Skewness and Kurtosis
    # Skewness requires at least 3 samples with non-zero variance
    # Kurtosis requires at least 4 samples with non-zero variance
    is_constant = (min_val is not None and max_val is not None and min_val == max_val)

    if n_valid >= 3 and not is_constant and (std_val or 0) > 0:
        skew_val = safe_float(valid_series.skew())
    else:
        skew_val = None

    if n_valid >= 4 and not is_constant and (std_val or 0) > 0:
        kurt_val = safe_float(valid_series.kurt())
    else:
        kurt_val = None

    # Outliers based on Tukey's boxplot fences: [q25 - k*iqr, q75 + k*iqr]
    outlier_count = 0
    lower_bound = None
    upper_bound = None

    if detect_outliers and q25 is not None and q75 is not None and iqr_val is not None:
        lower_bound = safe_float(q25 - (outlier_multiplier * iqr_val))
        upper_bound = safe_float(q75 + (outlier_multiplier * iqr_val))
        if lower_bound is not None and upper_bound is not None:
            outliers = valid_series[(valid_series < lower_bound) | (valid_series > upper_bound)]
            outlier_count = int(len(outliers))

    # Histogram calculation
    hist_result = None
    if n_valid >= 1 and min_val is not None and max_val is not None:
        try:
            if is_constant:
                # Constant column: single bin
                hist_result = HistogramResult(
                    bins=[min_val, min_val + 1.0],
                    counts=[n_valid]
                )
            else:
                counts, bin_edges = np.histogram(valid_series, bins=min(num_bins, max(2, n_valid)))
                clean_bins = [safe_float(b) or 0.0 for b in bin_edges]
                clean_counts = [int(c) for c in counts]
                hist_result = HistogramResult(bins=clean_bins, counts=clean_counts)
        except Exception:
            hist_result = None

    return NumericMetrics(
        count=n_total,
        nonNullCount=n_valid,
        nullCount=n_null,
        mean=mean_val,
        median=median_val,
        stdDev=std_val,
        variance=var_val,
        min=min_val,
        max=max_val,
        q25=q25,
        q75=q75,
        iqr=iqr_val,
        skewness=skew_val,
        kurtosis=kurt_val,
        outlierCount=outlier_count,
        lowerOutlierBound=lower_bound,
        upperOutlierBound=upper_bound,
        histogram=hist_result,
    )

def profile_dataset(request: ProfileRequest) -> ProfileResponse:
    """
    Profile a dataset using pandas and NumPy.
    Deterministically computes row/column counts, null distributions, descriptive statistics,
    outliers, histograms, and optional correlation matrices.
    """
    start_time = time.perf_counter()

    column_defs = request.columns
    rows = request.rows
    options = request.options

    # Apply optional sample limit if requested
    if options.sampleLimit and len(rows) > options.sampleLimit:
        effective_rows = rows[:options.sampleLimit]
    else:
        effective_rows = rows

    row_count = len(rows)
    column_count = len(column_defs)

    # Initialize DataFrame
    if len(effective_rows) > 0:
        df = pd.DataFrame(effective_rows)
    else:
        df = pd.DataFrame(columns=[c.name for c in column_defs])

    # Ensure all declared columns are present in DataFrame
    for col in column_defs:
        if col.name not in df.columns:
            df[col.name] = np.nan

    columns_profile: Dict[str, ColumnProfile] = {}
    numeric_column_names: List[str] = []

    for col in column_defs:
        col_name = col.name
        col_type = col.dataType
        is_num = is_numeric_type(col_type)

        series = df[col_name]
        total_count = row_count

        # Null check
        # For non-numeric, treat None and empty string as null if applicable
        null_mask = series.isna()
        null_count = int(null_mask.sum())
        non_null_count = total_count - null_count

        # Distinct count
        try:
            distinct_count = int(series.nunique(dropna=True))
        except Exception:
            distinct_count = 0

        numeric_metrics = None
        if is_num:
            numeric_column_names.append(col_name)
            numeric_metrics = compute_column_numeric_metrics(
                series=series,
                detect_outliers=options.detectOutliers,
                outlier_multiplier=options.outlierIqrMultiplier,
                num_bins=options.histogramBins
            )

        columns_profile[col_name] = ColumnProfile(
            name=col_name,
            dataType=col_type,
            isNumeric=is_num,
            totalCount=total_count,
            nonNullCount=non_null_count,
            nullCount=null_count,
            distinctCount=distinct_count,
            numericMetrics=numeric_metrics
        )

    # Correlation Matrix (if requested and >= 2 numeric columns exist)
    correlations_dict: Optional[Dict[str, Dict[str, Optional[float]]]] = None
    if options.calculateCorrelations and len(numeric_column_names) >= 2 and len(effective_rows) >= 2:
        num_df = df[numeric_column_names].apply(pd.to_numeric, errors="coerce")
        corr_matrix = num_df.corr(method="pearson")

        correlations_dict = {}
        for c1 in numeric_column_names:
            correlations_dict[c1] = {}
            for c2 in numeric_column_names:
                if c1 in corr_matrix.columns and c2 in corr_matrix.index:
                    val = corr_matrix.loc[c2, c1]
                    correlations_dict[c1][c2] = safe_float(val)
                else:
                    correlations_dict[c1][c2] = None

    elapsed_ms = round((time.perf_counter() - start_time) * 1000, 2)

    return ProfileResponse(
        success=True,
        datasetId=request.datasetId,
        rowCount=row_count,
        columnCount=column_count,
        columns=columns_profile,
        correlations=correlations_dict,
        executionTimeMs=elapsed_ms
    )
