"""카카오페이증권 OpenAPI 조회 전용 MCP 서버 (https://dmnkx.com/mcp/kakao).

카카오페이증권 OpenAPI 중 조회 API만 MCP 도구로 만듭니다. 주문 생성·주문 취소·환전처럼 돈이 움직이는 쓰기 API는
도구로 만들지 않고, 토큰도 조회 권한(openapi:read)만 요청합니다. 주문 내역 조회는 거래 권한(openapi:trade)이 필요해서 뺐습니다.
인증은 토스·Dropbox MCP와 같은 고정 Bearer 토큰 또는 이 서비스용 OAuth 토큰입니다.
카카오 API 키(Client ID/Secret)는 비밀 볼륨에서 읽습니다.
"""

import asyncio
import contextlib
import json
import time

import httpx

import oauth
import toss_mcp
from mcp import types
from mcp.server.lowlevel import Server
from mcp.server.streamable_http_manager import StreamableHTTPSessionManager
from mcp.server.transport_security import TransportSecuritySettings

KAKAO_API = 'https://openapi.kakaopaysec.com'
SCOPE = 'openapi:read'
SCOPES = ['kakaopaysec:read']
CONSENT = '승인하면 이 앱이 카카오페이증권의 시세와 내 계좌·보유 주식·예수금을 조회할 수 있습니다. 주문은 할 수 없습니다.'
RESOURCE = oauth.register_resource('/mcp/kakao', SCOPES, '카카오페이증권 조회', CONSENT)
MAX_RESULT_CHARS = 100_000
ACCOUNT_HEADER = 'account-sequence'
MARKETS = ['KOSPI', 'KOSDAQ', 'NYSE', 'NASDAQ', 'AMEX']

KAKAO_CLIENT_ID = toss_mcp.read_secret('kakao-client-id')
KAKAO_CLIENT_SECRET = toss_mcp.read_secret('kakao-client-secret')


class KakaoError(Exception):
    pass


def error_info(response):
    """실패 응답에서 (코드, 메시지)를 뽑습니다. 토큰 발급 오류만 OAuth 형식입니다."""
    try:
        body = response.json()
    except ValueError:
        return None, response.text[:300]
    error = body.get('error') if isinstance(body, dict) else None
    if isinstance(error, dict):
        return error.get('code'), error.get('message') or json.dumps(error, ensure_ascii=False)[:300]
    if isinstance(error, str):
        return error, body.get('error_description') or error
    return None, response.text[:300]


class KakaoClient:
    """액세스 토큰은 키당 하나만 유효하므로(새로 받으면 이전 토큰이 무효) 서버 전체에서 하나를 공유합니다."""

    def __init__(self, transport=None):
        self.token = None
        self.expires_at = 0.0
        self.default_account = None
        self.lock = asyncio.Lock()
        self.http = None
        self.transport = transport

    def client(self):
        if self.http is None:
            self.http = httpx.AsyncClient(base_url=KAKAO_API, timeout=15, transport=self.transport)
        return self.http

    async def access_token(self, refresh=False):
        if not KAKAO_CLIENT_ID or not KAKAO_CLIENT_SECRET:
            raise KakaoError('카카오페이증권 API 키가 설정되지 않았습니다. 서버 비밀 설정의 카카오페이증권 항목에 '
                             'Client ID와 Client Secret을 넣고 서버에서 ./deploy.sh restart를 실행하세요.')
        async with self.lock:
            if not refresh and self.token and time.time() < self.expires_at - 300:
                return self.token
            response = await self.client().post('/oauth2/token', data={
                'grant_type': 'client_credentials',
                'client_id': KAKAO_CLIENT_ID,
                'client_secret': KAKAO_CLIENT_SECRET,
                'scope': SCOPE,
            })
            if response.status_code != 200:
                code, message = error_info(response)
                raise KakaoError(f'카카오페이증권 토큰 발급 실패 (HTTP {response.status_code}, {code}): {message}')
            body = response.json()
            self.token = body['access_token']
            self.expires_at = time.time() + int(body.get('expires_in', 3600))
            return self.token

    async def request(self, method, path, params=None, body=None, account=None):
        headers = {}
        if account is not None:
            headers[ACCOUNT_HEADER] = str(account)
        refreshed = waited = False
        while True:
            token = await self.access_token()
            response = await self.client().request(method, path, params=params, json=body,
                                                   headers={**headers, 'Authorization': f'Bearer {token}'})
            code, message = error_info(response) if response.status_code >= 400 else (None, None)
            if response.status_code == 401 and code in ('EXPIRED_TOKEN', 'REVOKED_TOKEN', 'INVALID_TOKEN') and not refreshed:
                refreshed = True
                await self.access_token(refresh=True)
                continue
            if response.status_code == 429 and not waited:
                waited = True
                try:
                    wait = float(((response.json().get('error') or {}).get('data') or {}).get('retry_after_seconds') or 1)
                except (ValueError, AttributeError):
                    wait = 1
                await asyncio.sleep(min(wait, 3))
                continue
            if response.status_code >= 400:
                raise KakaoError(f'카카오페이증권 API 오류 (HTTP {response.status_code}, {code}): {message}')
            return response.json()

    async def account(self, requested):
        """계좌를 따로 지정하지 않으면 주식계좌(STOCK), 없으면 첫 계좌를 씁니다."""
        if requested is not None:
            return requested
        if self.default_account is None:
            result = (await self.request('GET', '/api/v1/accounts')).get('result') or {}
            accounts = result.get('accounts') or []
            if not accounts:
                raise KakaoError('조회할 수 있는 카카오페이증권 계좌가 없습니다.')
            stock = [a for a in accounts if a.get('account_type') == 'STOCK']
            self.default_account = (stock or accounts)[0]['account_sequence']
        return self.default_account


kakao = KakaoClient()


def schema(properties, required=()):
    return {'type': 'object', 'properties': properties, 'required': list(required), 'additionalProperties': False}


ACCOUNT = {'type': 'string', 'description': '계좌 순번(account_sequence). 비우면 주식계좌를 씁니다. kakao_list_accounts로 확인합니다.'}
SYMBOL = {'type': 'string', 'description': '종목 코드. 국내는 6자리(예: 005930), 미국은 티커(예: AAPL).'}
MARKET = {'type': 'string', 'enum': MARKETS, 'description': '시장'}

# 도구 정의: 이름, 설명, 입력 스키마, HTTP 메서드, 경로, 쿼리로 보낼 인자, 계좌가 필요한지
TOOL_SPECS = [
    ('kakao_list_accounts', '내 카카오페이증권 계좌 목록(계좌 순번, 번호, 종류)을 봅니다.',
     schema({}), 'GET', '/api/v1/accounts', [], False),
    ('kakao_get_positions', '계좌의 보유 종목(수량, 평균 매입가, 현재가, 평가금액, 손익)과 합계를 봅니다.',
     schema({'account': ACCOUNT, 'symbol': {'type': 'string', 'description': '이 종목만 보기(선택)'}}),
     'GET', '/api/v1/positions', ['symbol'], True),
    ('kakao_get_cash_balance', '계좌의 원화·달러 예수금, 출금 가능 금액, 환전 가능 금액을 봅니다.',
     schema({'account': ACCOUNT}), 'GET', '/api/v1/cash-balance', [], True),
    ('kakao_get_base_exchange_rate', '기준 환율(USD/KRW)을 봅니다.',
     schema({'base_currency': {'type': 'string', 'enum': ['USD'], 'description': '기준 통화(현재 USD만 지원, 기본 USD)'}}),
     'GET', '/api/v1/exchange-rate/base', ['base_currency'], False),
    ('kakao_get_applied_exchange_rate', '내 계좌에 적용되는 환전 환율을 봅니다(주식계좌만).',
     schema({'account': ACCOUNT, 'sell_currency': {'type': 'string', 'enum': ['KRW', 'USD'], 'description': '팔 통화'},
             'buy_currency': {'type': 'string', 'enum': ['KRW', 'USD'], 'description': '살 통화'}},
            ['sell_currency', 'buy_currency']),
     'GET', '/api/v1/exchange-rate/applied', ['sell_currency', 'buy_currency'], True),
    ('kakao_list_instruments', '시장별 종목 목록을 봅니다(종목 수가 많아 응답이 길 수 있습니다).',
     schema({'market': MARKET}, ['market']), 'GET', '/api/v1/instruments', ['market'], False),
    ('kakao_find_instrument_markets', '종목 코드가 어느 시장에 있는지, 종목 이름과 함께 찾습니다.',
     schema({'symbol': SYMBOL}, ['symbol']), 'GET', '/api/v1/instruments/markets', ['symbol'], False),
    ('kakao_get_instrument_detail', '종목의 상태, 통화, 상·하한가, 시가·고가·저가·종가, 거래량·거래대금을 봅니다.',
     schema({'symbol': SYMBOL, 'market': MARKET}, ['symbol', 'market']),
     'GET', '/api/v1/instruments/detail', ['symbol', 'market'], False),
    ('kakao_get_orderbook', '종목의 호가(매도·매수 가격과 잔량)를 봅니다.',
     schema({'symbol': SYMBOL, 'market': MARKET}, ['symbol', 'market']),
     'GET', '/api/v1/instruments/orderbook', ['symbol', 'market'], False),
    ('kakao_get_candles', '종목의 일봉 차트(시가·고가·저가·종가·거래량)를 봅니다. 더 보려면 응답의 next_key를 넘깁니다.',
     schema({'symbol': SYMBOL, 'market': MARKET, 'size': {'type': 'integer', 'description': '봉 개수 (1~500, 기본 100)'},
             'next_key': {'type': 'string', 'description': '이전 응답의 next_key (다음 구간)'}}, ['symbol', 'market']),
     'GET', '/api/v1/instruments/charts', ['symbol', 'market', 'size', 'next_key'], False),
    ('kakao_get_warnings', '종목의 투자 유의 정보(경고·주의 구분)를 봅니다.',
     schema({'symbol': SYMBOL, 'market': MARKET}, ['symbol', 'market']),
     'GET', '/api/v1/instruments/warnings', ['symbol', 'market'], False),
    ('kakao_get_buyable_amount', '계좌의 매수 가능 금액을 봅니다(주식계좌만).',
     schema({'account': ACCOUNT, 'currency': {'type': 'string', 'enum': ['KRW', 'USD'], 'description': '통화'}}, ['currency']),
     'GET', '/api/v1/orders/buyable-amount', ['currency'], True),
    ('kakao_get_sellable_quantity', '계좌에서 종목의 매도 가능 수량을 봅니다(주식계좌만).',
     schema({'account': ACCOUNT, 'symbol': SYMBOL, 'market': MARKET}, ['symbol', 'market']),
     'GET', '/api/v1/orders/sellable-quantity', ['symbol', 'market'], True),
]
TOOLS = {spec[0]: spec for spec in TOOL_SPECS}

PRICES_TOOL = types.Tool(
    name='kakao_get_prices',
    description='여러 종목의 현재가, 전일 대비 변동, 변동률을 한 번에 봅니다(최대 100개). 상태를 바꾸지 않는 조회입니다.',
    inputSchema=schema({'instruments': {
        'type': 'array', 'minItems': 1, 'maxItems': 100,
        'items': schema({'symbol': SYMBOL, 'market': MARKET}, ['symbol', 'market']),
        'description': '조회할 종목 목록'}}, ['instruments']))

server = Server(
    'dmnkx-kakaopaysec',
    version='1.0.0',
    instructions='카카오페이증권 OpenAPI 조회 전용입니다. 주문·취소·환전은 지원하지 않고, 주문 내역 조회도 거래 권한이 필요해 지원하지 않습니다. '
                 '종목 코드는 국내는 6자리(예: 005930), 미국은 티커(예: AAPL)를 쓰고 시장(KOSPI, KOSDAQ, NYSE, NASDAQ, AMEX)도 함께 지정합니다. '
                 '시장을 모르면 kakao_find_instrument_markets로 찾습니다.',
)


@server.list_tools()
async def list_tools():
    return [types.Tool(name=name, description=description, inputSchema=input_schema)
            for name, description, input_schema, *_ in TOOL_SPECS] + [PRICES_TOOL]


def as_text(value):
    text = json.dumps(value, ensure_ascii=False, indent=1)
    if len(text) > MAX_RESULT_CHARS:
        text = text[:MAX_RESULT_CHARS] + '\n… (응답이 길어 잘렸습니다. 조건을 좁혀 다시 호출하세요.)'
    return [types.TextContent(type='text', text=text)]


@server.call_tool()
async def call_tool(name, arguments):
    args = dict(arguments or {})
    if name == 'kakao_get_prices':
        instruments = args.get('instruments')
        if not isinstance(instruments, list) or not 1 <= len(instruments) <= 100:
            raise KakaoError('instruments는 1~100개의 {symbol, market} 목록이어야 합니다.')
        body = {'instruments': [{'symbol': str(i['symbol']), 'market': str(i['market'])} for i in instruments]}
        return as_text(await kakao.request('POST', '/api/v1/instruments/prices', body=body))
    spec = TOOLS.get(name)
    if spec is None:
        raise KakaoError(f'알 수 없는 도구입니다: {name}')
    _, _, _, method, path, query, needs_account = spec
    params = {key: args[key] for key in query if args.get(key) is not None}
    if name == 'kakao_get_base_exchange_rate':
        params.setdefault('base_currency', 'USD')
    if name == 'kakao_get_candles':
        params['interval'] = '1d'  # 현재 일봉(1d)만 지원하고 필수 값입니다.
    account = await kakao.account(args.get('account')) if needs_account else None
    return as_text(await kakao.request(method, path, params, account=account))


session_manager = StreamableHTTPSessionManager(
    app=server,
    json_response=True,
    stateless=True,
    security_settings=TransportSecuritySettings(enable_dns_rebinding_protection=True,
                                                allowed_hosts=toss_mcp.ALLOWED_HOSTS, allowed_origins=[]),
)


@contextlib.asynccontextmanager
async def lifespan(_app):
    async with session_manager.run():
        try:
            yield
        finally:
            if kakao.http is not None:
                await kakao.http.aclose()


endpoint = toss_mcp.McpEndpoint(RESOURCE, session_manager)
