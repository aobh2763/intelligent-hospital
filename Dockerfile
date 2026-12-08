# Integrated intelligent agent for emergency management
#   docker build -t intelligent-hospital .
#   docker run --rm -p 8000:8000 intelligent-hospital      # web interface on http://localhost:8000
FROM python:3.14-slim-trixie

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

# SWI-Prolog for the knowledge base; a compiler only while janus-swi is built
COPY requirements.txt /tmp/requirements.txt
RUN apt-get update \
 && apt-get install -y --no-install-recommends swi-prolog-nox gcc libc6-dev \
 && pip install -r /tmp/requirements.txt \
 && apt-get purge -y gcc libc6-dev && apt-get autoremove -y \
 && rm -rf /var/lib/apt/lists/* /tmp/requirements.txt

WORKDIR /app
COPY . .
RUN useradd --create-home agent && chown -R agent /app
USER agent

EXPOSE 8000
CMD ["python", "src/web_server.py", "--host", "0.0.0.0", "--port", "8000"]
