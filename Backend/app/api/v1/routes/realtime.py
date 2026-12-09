import os
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy.orm import Session
from jose import jwt

from app.db.database import get_db
from app.core.security import get_current_owner
from app.services.restaurant import get_owner_restaurant

router = APIRouter(
    prefix="/realtime",
    tags=["Realtime"],
)


@router.post("/token")
def create_realtime_token(
    response: Response,
    owner=Depends(get_current_owner),
    db: Session = Depends(get_db),
):
    restaurant = get_owner_restaurant(db, owner.id)

    secret = os.getenv("REALTIME_TOKEN_SECRET")

    if not secret:
        raise HTTPException(
            status_code=503,
            detail="Realtime authentication is not configured",
        )

    now = datetime.now(timezone.utc)

    payload = {
        "sub": str(owner.id),
        "role": "restaurant",
        "restaurant_id": str(restaurant.id),
        "rooms": [f"restaurant:{restaurant.id}"],
        "type": "realtime",
        "iss": "vigofeast-restaurant",
        "aud": "vigofeast-realtime",
        "iat": now,
        "exp": now + timedelta(minutes=5),
    }

    token = jwt.encode(
        payload,
        secret,
        algorithm="HS256",
    )

    response.headers["Cache-Control"] = "no-store"

    return {
        "token": token,
        "expires_in": 300,
        "restaurant_id": str(restaurant.id),
    }
