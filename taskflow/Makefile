.PHONY: up down logs build backend-test frontend-test test

up:
	docker compose up --build

down:
	docker compose down

logs:
	docker compose logs -f

build:
	docker compose build

backend-test:
	cd backend && python -m pytest

frontend-test:
	cd frontend && npm run test -- --run && npm run build

test: backend-test frontend-test
