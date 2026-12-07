# payload_telemetry
Payload telemetry code development. Includes onboard firmware and ground station software.

Please run ground station software with following command:

python -m ground_station_software.src.main

# terminal 1
.\.venv\Scripts\python.exe -m uvicorn ground_station_software.src.server.sockets.app:app --port 8000
# terminal 2
cd ground_station_software\src\client\dashboard; npm run dev
