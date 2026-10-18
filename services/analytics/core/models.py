import os
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field, field_validator

# Configurable limits with safe defaults
MAX_ROWS = int(os.environ.get("ANALYTICS_MAX_ROWS", "100000"))
MAX_COLUMNS = int(os.environ.get("ANALYTICS_MAX_COLUMNS", "500"))

class ColumnDefinition(BaseModel):
    name: str = Field(..., min_length=1, max_length=255, description="Column identifier name")
    dataType: str = Field(default="text", description="Data type: numeric, integer, text, boolean, date, timestamp, etc.")

class ProfilingOptions(BaseModel):
    calculateCorrelations: bool = Field(default=False, description="Calculate pairwise correlation matrix for numeric columns")
    detectOutliers: bool = Field(default=True, description="Calculate IQR-based outlier count and boundaries")
    sampleLimit: Optional[int] = Field(default=None, ge=1, le=MAX_ROWS, description="Optional cap on rows sampled for heavy computations")
    outlierIqrMultiplier: float = Field(default=1.5, ge=0.5, le=5.0, description="Multiplier for IQR outlier threshold (standard 1.5)")
    histogramBins: int = Field(default=10, ge=2, le=100, description="Number of histogram bins for numeric columns")

class ProfileRequest(BaseModel):
    datasetId: Optional[str] = Field(default=None, max_length=255, description="Dataset identifier")
    columns: List[ColumnDefinition] = Field(..., min_length=1, description="List of columns to profile")
    rows: List[Dict[str, Any]] = Field(default_factory=list, description="Array of row objects")
    options: ProfilingOptions = Field(default_factory=ProfilingOptions, description="Profiling execution options")

    @field_validator("columns")
    @classmethod
    def validate_columns_length(cls, v: List[ColumnDefinition]) -> List[ColumnDefinition]:
        if len(v) > MAX_COLUMNS:
            raise ValueError(f"Exceeded maximum allowed columns limit ({MAX_COLUMNS}). Received {len(v)}.")
        # Ensure column names are unique
        names = [col.name for col in v]
        if len(names) != len(set(names)):
            raise ValueError("Duplicate column names are not allowed in profile request.")
        return v

    @field_validator("rows")
    @classmethod
    def validate_rows_length(cls, v: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        if len(v) > MAX_ROWS:
            raise ValueError(f"Exceeded maximum allowed rows limit ({MAX_ROWS}). Received {len(v)}.")
        return v

class HistogramResult(BaseModel):
    bins: List[float]
    counts: List[int]

class NumericMetrics(BaseModel):
    count: int
    nonNullCount: int
    nullCount: int
    mean: Optional[float] = None
    median: Optional[float] = None
    stdDev: Optional[float] = None
    variance: Optional[float] = None
    min: Optional[float] = None
    max: Optional[float] = None
    q25: Optional[float] = None
    q75: Optional[float] = None
    iqr: Optional[float] = None
    skewness: Optional[float] = None
    kurtosis: Optional[float] = None
    outlierCount: Optional[int] = None
    lowerOutlierBound: Optional[float] = None
    upperOutlierBound: Optional[float] = None
    histogram: Optional[HistogramResult] = None

class ColumnProfile(BaseModel):
    name: str
    dataType: str
    isNumeric: bool
    totalCount: int
    nonNullCount: int
    nullCount: int
    distinctCount: int
    numericMetrics: Optional[NumericMetrics] = None

class ProfileResponse(BaseModel):
    success: bool = True
    datasetId: Optional[str] = None
    rowCount: int
    columnCount: int
    columns: Dict[str, ColumnProfile]
    correlations: Optional[Dict[str, Dict[str, Optional[float]]]] = None
    conventions: Dict[str, str] = Field(
        default_factory=lambda: {
            "stdDev": "Sample standard deviation (ddof=1, unbiased, Bessel's correction)",
            "variance": "Sample variance (ddof=1)",
            "quantiles": "Linear percentile interpolation (q25=0.25, q75=0.75)",
            "iqr": "q75 - q25",
            "outliers": "Tukey's fences: [q25 - k*iqr, q75 + k*iqr] where k=1.5",
            "skewness": "Fisher-Pearson standardized moment coefficient (null if n < 3 or variance = 0)",
            "kurtosis": "Fisher's excess kurtosis (null if n < 4 or variance = 0, normal distribution = 0.0)"
        }
    )
    executionTimeMs: float
