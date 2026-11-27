# Paisa Business: Step 1 (Eligibility Engine + Homepage)

## Backend (Python)
    cd backend && python -m venv venv && source venv/bin/activate
    pip install -r requirements.txt
    uvicorn main:app --reload        # http://localhost:8000/docs

## Frontend (React)
    cd frontend && npm install && npm run dev   # http://localhost:5173

## Next
1. Replace BANKS in backend/engine.py with real bank policy sheets
2. PostgreSQL instead of the in-memory LEADS list
3. OTP verification, login/roles, then CRM (Phase 2)
