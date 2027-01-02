import os
from dotenv import load_dotenv

load_dotenv()

SECRET_KEY = os.getenv("SECRET_KEY")
ALGORITHM = os.getenv("ALGORITHM", "HS256")
ACCESS_TOKEN_EXPIRE_MINUTES = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "15"))
REFRESH_TOKEN_EXPIRE_DAYS = int(os.getenv("REFRESH_TOKEN_EXPIRE_DAYS", "30"))
COOKIE_SECURE = os.getenv("COOKIE_SECURE", "false").lower() == "true"
ALLOW_DEMO_REFUND_CREATION = os.getenv("ALLOW_DEMO_REFUND_CREATION", "false").lower() == "true"

AWS_S3_BUCKET = os.getenv("AWS_S3_BUCKET", "vigofeast-media")
AWS_REGION = os.getenv("AWS_REGION", "ap-south-2")
AWS_S3_PUBLIC_BASE_URL = (
    os.getenv("AWS_S3_PUBLIC_BASE_URL", "").strip().rstrip("/")
    or f"https://{AWS_S3_BUCKET}.s3.{AWS_REGION}.amazonaws.com"
)
S3_PRESIGNED_URL_EXPIRE_SECONDS = int(
    os.getenv("S3_PRESIGNED_URL_EXPIRE_SECONDS", "300")
)

VAPID_PUBLIC_KEY = os.getenv("VAPID_PUBLIC_KEY", "").strip()
VAPID_PRIVATE_KEY = os.getenv("VAPID_PRIVATE_KEY", "").strip()
VAPID_SUBJECT = os.getenv("VAPID_SUBJECT", "mailto:support@vigofeast.swais.in").strip()
INTERNAL_PUSH_SECRET = os.getenv("INTERNAL_PUSH_SECRET", "").strip()
