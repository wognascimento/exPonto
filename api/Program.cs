using System.IdentityModel.Tokens.Jwt;
using System.Data;
using System.Globalization;
using System.IO.Compression;
using System.Net;
using System.Net.Mail;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Dapper;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;
using Npgsql;

var builder = WebApplication.CreateBuilder(args);
builder.Configuration.AddJsonFile("appsettings.Local.json", optional: true, reloadOnChange: true);

builder.Services.ConfigureHttpJsonOptions(options =>
{
    options.SerializerOptions.DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull;
});

var connectionString = builder.Configuration.GetConnectionString("Postgres")
    ?? "Host=localhost;Port=5432;Database=ponto_biometrico;Username=postgres;Password=postgres";
var jwtSecret = builder.Configuration["Jwt:Secret"] ?? "your-super-secret-key-change-in-production";
var jwtExpirationHours = int.TryParse(builder.Configuration["Jwt:ExpirationHours"], out var hours) ? hours : 24;

builder.Services.Configure<EmailOptions>(builder.Configuration.GetSection("Email"));
builder.Services.Configure<AppLinksOptions>(builder.Configuration.GetSection("AppLinks"));
builder.Services.Configure<LocationAdjustmentOptions>(builder.Configuration.GetSection("LocationAdjustment"));
var publicBackendUrl = ResolvePublicBackendUrl(builder.Environment.ContentRootPath);
builder.Services.PostConfigure<LocationAdjustmentOptions>(options =>
{
    var configuredUrl = FirstNonBlank(publicBackendUrl, options.PublicBaseUrl);
    options.PublicBaseUrl = NormalizePublicBaseUrl(configuredUrl);
});
builder.Services.AddTransient<UserNotificationEmailService>();
builder.Services.AddTransient<LocationAdjustmentEmailService>();
builder.Services.AddTransient<ApontamentoSyncEmailService>();
builder.Services.AddTransient<BeatAdjustmentEmailService>();

builder.Services.AddSingleton(_ =>
{
    var dataSourceBuilder = new NpgsqlDataSourceBuilder(connectionString);
    return dataSourceBuilder.Build();
});

var signingKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtSecret));
builder.Services
    .AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options =>
    {
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = false,
            ValidateAudience = false,
            ValidateIssuerSigningKey = true,
            IssuerSigningKey = signingKey,
            ClockSkew = TimeSpan.FromMinutes(2)
        };
    });

builder.Services.AddAuthorization();
builder.Services.AddCors(options =>
{
    options.AddPolicy("app", policy =>
    {
        var origins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? Array.Empty<string>();
        if (origins.Length == 0)
        {
            policy.AllowAnyOrigin().AllowAnyHeader().AllowAnyMethod();
            return;
        }

        policy.WithOrigins(origins).AllowAnyHeader().AllowAnyMethod();
    });
});

var app = builder.Build();
app.UseCors("app");
app.UseAuthentication();
app.UseAuthorization();

app.MapGet("/", () => Results.Redirect("/api"));

var api = app.MapGroup("/api");

api.MapGet("/", () => new { message = "Sistema de Controle de Ponto - API ASP.NET Core + PostgreSQL" });
api.MapGet("/health", async (NpgsqlDataSource dataSource) =>
{
    await using var db = await dataSource.OpenConnectionAsync();
    var ok = await db.ExecuteScalarAsync<int>("select 1");
    return Results.Ok(new { status = ok == 1 ? "healthy" : "degraded", timestamp = DateTime.UtcNow });
});

api.MapPost("/auth/register", async (
    UserCreate request,
    NpgsqlDataSource dataSource,
    UserNotificationEmailService emailService,
    CancellationToken cancellationToken) =>
{
    await using var db = await dataSource.OpenConnectionAsync();
    var normalizedEmail = request.Email.Trim();
    var exists = await db.ExecuteScalarAsync<bool>(
        "select exists(select 1 from users where lower(email) = lower(@Email))",
        new { Email = normalizedEmail });
    if (exists) return Results.BadRequest(new { detail = "Email ja cadastrado" });

    await using var transaction = await db.BeginTransactionAsync(cancellationToken);

    var temporaryPassword = GenerateTemporaryPassword();
    var user = new UserRow
    {
        Id = NewId(),
        Nome = request.Nome,
        Email = normalizedEmail,
        PasswordHash = BCrypt.Net.BCrypt.HashPassword(temporaryPassword),
        MustChangePassword = true,
        Ativo = true,
        CreatedAt = DateTime.UtcNow
    };

    await db.ExecuteAsync("""
        insert into users (id, nome, email, password_hash, must_change_password, ativo, created_at)
        values (@Id, @Nome, @Email, @PasswordHash, @MustChangePassword, @Ativo, @CreatedAt)
        """, user, transaction);

    var funcoes = await EnsureDefaultFuncoes(db, user.Id, transaction);
    if (request.Funcoes is { Count: > 0 })
    {
        await ReplaceFuncoes(db, user.Id, request.Funcoes, transaction);
        funcoes = await QueryFuncoes(db, user.Id, transaction);
    }

    if (request.ClienteIds is { Count: > 0 })
    {
        await ReplaceUserClientes(db, user.Id, request.ClienteIds, transaction);
    }

    var emailSent = await emailService.SendUserRegisteredAsync(user, temporaryPassword, request.UrlAndroid, request.UrlIos, cancellationToken);
    if (!emailSent)
    {
        await transaction.RollbackAsync(cancellationToken);
        return Results.Problem(
            detail: "Usuario nao cadastrado porque o email de boas-vindas nao foi enviado. Verifique Email:FromAddress e as configuracoes SMTP.",
            statusCode: StatusCodes.Status502BadGateway,
            title: "Falha ao enviar email");
    }

    await transaction.CommitAsync(cancellationToken);

    var clientes = await QueryClientes(db, user.Id);

    return Results.Ok(ToUserResponse(user, funcoes, clientes));
});

api.MapPost("/auth/login", async (LoginRequest request, NpgsqlDataSource dataSource, ILogger<Program> logger) =>
{
    await using var db = await dataSource.OpenConnectionAsync();
    var email = request.Email.Trim();
    var password = request.Password.Trim();
    var user = await db.QuerySingleOrDefaultAsync<UserRow>("""
        select id, nome, email, password_hash as PasswordHash, must_change_password as MustChangePassword,
               ativo, created_at as CreatedAt, updated_at as UpdatedAt
        from users
        where lower(email) = lower(@Email)
        """, new { Email = email });

    if (user is null || !BCrypt.Net.BCrypt.Verify(password, user.PasswordHash))
    {
        logger.LogWarning("Falha de login para {Email}: credenciais invalidas", email);
        return Results.Json(new { detail = "Email ou senha invalidos" }, statusCode: StatusCodes.Status401Unauthorized);
    }

    if (!user.Ativo)
    {
        return Results.BadRequest(new { detail = "Usuario inativo" });
    }

    var token = CreateToken(user.Id, request.DeviceId, jwtSecret, jwtExpirationHours);
    var expiresAt = DateTime.UtcNow.AddHours(jwtExpirationHours);
    var deviceLogin = await RegisterDeviceLogin(db, user.Id, request.DeviceId);

    await db.ExecuteAsync("delete from sessions where user_id = @UserId", new { UserId = user.Id });
    await db.ExecuteAsync("""
        insert into sessions (id, user_id, device_id, token, created_at, expires_at)
        values (@Id, @UserId, @DeviceId, @Token, @CreatedAt, @ExpiresAt)
        """, new
    {
        Id = NewId(),
        UserId = user.Id,
        request.DeviceId,
        Token = token,
        CreatedAt = DateTime.UtcNow,
        ExpiresAt = expiresAt
    });

    var funcoes = await EnsureDefaultFuncoes(db, user.Id);
    var clientes = await QueryClientes(db, user.Id);

    return Results.Ok(new
    {
        access_token = token,
        token_type = "bearer",
        user = ToUserResponse(user, funcoes, clientes),
        must_change_password = user.MustChangePassword,
        device_id = request.DeviceId,
        previous_device_blocked = deviceLogin.PreviousDeviceBlocked,
        current_device_was_blocked = deviceLogin.CurrentDeviceWasBlocked
    });
});

api.MapPost("/auth/logout", async (HttpContext http, NpgsqlDataSource dataSource) =>
{
    await using var db = await dataSource.OpenConnectionAsync();
    var token = BearerToken(http);
    if (!string.IsNullOrWhiteSpace(token))
    {
        await db.ExecuteAsync("delete from sessions where token = @Token", new { Token = token });
    }
    return Results.Ok(new { message = "Logout realizado com sucesso" });
}).RequireAuthorization();

api.MapGet("/auth/me", async (HttpContext http, NpgsqlDataSource dataSource) =>
{
    await using var db = await dataSource.OpenConnectionAsync();
    var user = await CurrentUser(http, db);
    if (user is null) return Results.Unauthorized();

    var funcoes = await EnsureDefaultFuncoes(db, user.Id);
    var clientes = await QueryClientes(db, user.Id);
    return Results.Ok(ToUserResponse(user, funcoes, clientes));
}).RequireAuthorization();

api.MapPost("/auth/change-password", async (ChangePasswordRequest request, HttpContext http, NpgsqlDataSource dataSource) =>
{
    await using var db = await dataSource.OpenConnectionAsync();
    var user = await CurrentUser(http, db);
    if (user is null) return Results.Unauthorized();
    if (!BCrypt.Net.BCrypt.Verify(request.CurrentPassword, user.PasswordHash))
    {
        return Results.BadRequest(new { detail = "Senha atual incorreta" });
    }

    await db.ExecuteAsync("""
        update users
        set password_hash = @PasswordHash, must_change_password = false, updated_at = @UpdatedAt
        where id = @Id
        """, new
    {
        user.Id,
        PasswordHash = BCrypt.Net.BCrypt.HashPassword(request.NewPassword),
        UpdatedAt = DateTime.UtcNow
    });

    return Results.Ok(new { message = "Senha alterada com sucesso" });
}).RequireAuthorization();

api.MapPost("/auth/forgot-password", async (
    ForgotPasswordRequest request,
    NpgsqlDataSource dataSource,
    UserNotificationEmailService emailService,
    CancellationToken cancellationToken) =>
{
    await using var db = await dataSource.OpenConnectionAsync();
    var normalizedEmail = request.Email.Trim();
    if (string.IsNullOrWhiteSpace(normalizedEmail))
    {
        return Results.BadRequest(new { detail = "Informe o email." });
    }

    var user = await db.QuerySingleOrDefaultAsync<UserRow>("""
        select id, nome, email, password_hash as PasswordHash, must_change_password as MustChangePassword,
               ativo, created_at as CreatedAt, updated_at as UpdatedAt
        from users
        where lower(email) = lower(@Email)
        """, new { Email = normalizedEmail });

    if (user is null || !user.Ativo)
    {
        return Results.Ok(new { message = "Se o email estiver cadastrado, voce recebera um codigo de recuperacao." });
    }

    var code = GeneratePasswordResetCode();
    var createdAt = DateTime.UtcNow;
    var expiresAt = createdAt.AddMinutes(15);

    await db.ExecuteAsync("delete from password_reset_codes where user_id = @UserId or expires_at < now() or consumed_at is not null", new { UserId = user.Id });
    await db.ExecuteAsync("""
        insert into password_reset_codes (id, user_id, code, created_at, expires_at)
        values (@Id, @UserId, @Code, @CreatedAt, @ExpiresAt)
        """, new
    {
        Id = NewId(),
        UserId = user.Id,
        Code = code,
        CreatedAt = createdAt,
        ExpiresAt = expiresAt
    });

    var emailSent = await emailService.SendPasswordResetCodeAsync(user, code, expiresAt, cancellationToken);
    if (!emailSent)
    {
        await db.ExecuteAsync("delete from password_reset_codes where user_id = @UserId and code = @Code", new { UserId = user.Id, Code = code });
        return Results.Problem(
            detail: "Nao foi possivel enviar o codigo de recuperacao por email.",
            statusCode: StatusCodes.Status502BadGateway,
            title: "Falha ao enviar email");
    }

    return Results.Ok(new { message = "Se o email estiver cadastrado, voce recebera um codigo de recuperacao." });
});

api.MapPost("/auth/reset-password", async (
    ResetPasswordRequest request,
    NpgsqlDataSource dataSource) =>
{
    await using var db = await dataSource.OpenConnectionAsync();
    var code = request.Token.Trim();
    if (string.IsNullOrWhiteSpace(code) || string.IsNullOrWhiteSpace(request.NewPassword))
    {
        return Results.BadRequest(new { detail = "Informe o codigo e a nova senha." });
    }

    var row = await db.QuerySingleOrDefaultAsync<PasswordResetCodeRow>("""
        select pr.id as Id, pr.user_id as UserId, pr.code as Code, pr.created_at as CreatedAt,
               pr.expires_at as ExpiresAt, pr.consumed_at as ConsumedAt,
               u.nome, u.email, u.password_hash as PasswordHash,
               u.must_change_password as MustChangePassword, u.ativo,
               u.created_at as UserCreatedAt, u.updated_at as UserUpdatedAt
        from password_reset_codes pr
        join users u on u.id = pr.user_id
        where pr.code = @Code
          and pr.consumed_at is null
          and pr.expires_at > now()
        order by pr.created_at desc
        limit 1
        """, new { Code = code });

    if (row is null || !row.Ativo)
    {
        return Results.BadRequest(new { detail = "Codigo invalido ou expirado." });
    }

    var now = DateTime.UtcNow;
    await db.ExecuteAsync("""
        update users
        set password_hash = @PasswordHash, must_change_password = false, updated_at = @UpdatedAt
        where id = @Id
        """, new
    {
        Id = row.UserId,
        PasswordHash = BCrypt.Net.BCrypt.HashPassword(request.NewPassword),
        UpdatedAt = now
    });

    await db.ExecuteAsync("""
        update password_reset_codes
        set consumed_at = @ConsumedAt
        where id = @Id
        """, new
    {
        Id = row.Id,
        ConsumedAt = now
    });

    await db.ExecuteAsync("delete from sessions where user_id = @UserId", new { UserId = row.UserId });

    return Results.Ok(new { message = "Senha redefinida com sucesso" });
});

api.MapPut("/users/{id}/authorizations", async (string id, UserAuthorizationUpdate request, HttpContext http, NpgsqlDataSource dataSource) =>
{
    await using var db = await dataSource.OpenConnectionAsync();
    var currentUser = await CurrentUser(http, db);
    if (currentUser is null) return Results.Unauthorized();

    var targetUser = await db.QuerySingleOrDefaultAsync<UserRow>("""
        select id, nome, email, password_hash as PasswordHash, must_change_password as MustChangePassword,
               ativo, created_at as CreatedAt, updated_at as UpdatedAt
        from users
        where id = @UserId and ativo = true
        """, new { UserId = id });

    if (targetUser is null) return Results.NotFound(new { detail = "Usuario nao encontrado" });

    if (request.Funcoes is not null)
    {
        await ReplaceFuncoes(db, targetUser.Id, request.Funcoes);
    }

    if (request.ClienteIds is not null)
    {
        await ReplaceUserClientes(db, targetUser.Id, request.ClienteIds);
    }

    var funcoes = await EnsureDefaultFuncoes(db, targetUser.Id);
    var clientes = await QueryClientes(db, targetUser.Id);
    return Results.Ok(ToUserResponse(targetUser, funcoes, clientes));
}).RequireAuthorization();

api.MapGet("/funcoes", async (HttpContext http, NpgsqlDataSource dataSource) =>
{
    await using var db = await dataSource.OpenConnectionAsync();
    var user = await CurrentUser(http, db);
    if (user is null) return Results.Unauthorized();

    var rows = await EnsureDefaultFuncoes(db, user.Id);
    return Results.Ok(rows.Select(ToFuncaoResponse));
}).RequireAuthorization();

api.MapPost("/funcoes", async (FuncaoCreate request, HttpContext http, NpgsqlDataSource dataSource) =>
{
    await using var db = await dataSource.OpenConnectionAsync();
    var user = await CurrentUser(http, db);
    if (user is null) return Results.Unauthorized();

    var row = new FuncaoRow
    {
        Id = NewId(),
        IdUsuario = user.Id,
        Funcao = request.Funcao,
        Valor = request.Valor,
        CreatedAt = DateTime.UtcNow
    };

    await db.ExecuteAsync("""
        insert into funcoes (id, id_usuario, funcao, valor, created_at)
        values (@Id, @IdUsuario, @Funcao, @Valor, @CreatedAt)
        """, row);

    return Results.Ok(ToFuncaoResponse(row));
}).RequireAuthorization();

api.MapPut("/funcoes/{id}", async (string id, FuncaoCreate request, HttpContext http, NpgsqlDataSource dataSource) =>
{
    await using var db = await dataSource.OpenConnectionAsync();
    var user = await CurrentUser(http, db);
    if (user is null) return Results.Unauthorized();

    var updated = await db.QuerySingleOrDefaultAsync<FuncaoRow>("""
        update funcoes
        set funcao = @Funcao, valor = @Valor, updated_at = @UpdatedAt
        where id = @Id and id_usuario = @UserId
        returning id, id_usuario as IdUsuario, funcao, valor, created_at as CreatedAt, updated_at as UpdatedAt
        """, new { Id = id, UserId = user.Id, request.Funcao, request.Valor, UpdatedAt = DateTime.UtcNow });

    return updated is null ? Results.NotFound(new { detail = "Funcao nao encontrada" }) : Results.Ok(ToFuncaoResponse(updated));
}).RequireAuthorization();

api.MapDelete("/funcoes/{id}", async (string id, HttpContext http, NpgsqlDataSource dataSource) =>
{
    await using var db = await dataSource.OpenConnectionAsync();
    var user = await CurrentUser(http, db);
    if (user is null) return Results.Unauthorized();

    await db.ExecuteAsync("delete from funcoes where id = @Id and id_usuario = @UserId", new { Id = id, UserId = user.Id });
    return Results.Ok(new { message = "Funcao excluida com sucesso" });
}).RequireAuthorization();

api.MapGet("/integrantes", async (HttpContext http, NpgsqlDataSource dataSource) =>
{
    await using var db = await dataSource.OpenConnectionAsync();
    var user = await CurrentUser(http, db);
    if (user is null) return Results.Unauthorized();

    var rows = await QueryIntegrantes(db, user.Id);
    return Results.Ok(rows.Select(i => ToIntegranteResponse(i)));
}).RequireAuthorization();

api.MapGet("/integrantes/all", async (HttpContext http, NpgsqlDataSource dataSource) =>
{
    await using var db = await dataSource.OpenConnectionAsync();
    var user = await CurrentUser(http, db);
    if (user is null) return Results.Unauthorized();

    var rows = await QueryIntegrantes(db, user.Id);
    return Results.Ok(rows.Select(i => ToIntegranteResponse(i)));
}).RequireAuthorization();

api.MapPost("/integrantes", async (IntegranteCreate request, HttpContext http, NpgsqlDataSource dataSource) =>
{
    await using var db = await dataSource.OpenConnectionAsync();
    var user = await CurrentUser(http, db);
    if (user is null) return Results.Unauthorized();

    var existing = await QueryIntegranteByIdOrCpf(db, request.Id, request.Cpf, user.Id);
    if (existing is not null)
    {
        var updated = existing with
        {
            Cpf = request.Cpf,
            Nome = request.Nome,
            FuncaoId = request.FuncaoId,
            BiometriaFacial = request.BiometriaFacial ?? existing.BiometriaFacial,
            FaceEncoding = request.FaceEncoding?.ToArray() ?? (request.BiometriaFacial is null ? existing.FaceEncoding : ImageSignature(request.BiometriaFacial).ToArray()),
            Ativo = true,
            UpdatedAt = DateTime.UtcNow
        };

        await db.ExecuteAsync("""
            update integrantes
            set cpf = @Cpf, nome = @Nome, funcao_id = @FuncaoId, biometria_facial = @BiometriaFacial,
                face_encoding = @FaceEncoding, ativo = @Ativo, updated_at = @UpdatedAt
            where id = @Id and id_usuario = @IdUsuario
            """, updated);

        var savedExisting = await QueryIntegrante(db, updated.Id, user.Id);
        return Results.Ok(ToIntegranteResponse(savedExisting!));
    }

    var row = new IntegranteRow
    {
        Id = string.IsNullOrWhiteSpace(request.Id) ? NewId() : request.Id,
        IdUsuario = user.Id,
        Cpf = request.Cpf,
        Nome = request.Nome,
        FuncaoId = request.FuncaoId,
        BiometriaFacial = request.BiometriaFacial,
        FaceEncoding = request.FaceEncoding?.ToArray() ?? (request.BiometriaFacial is null ? null : ImageSignature(request.BiometriaFacial).ToArray()),
        Ativo = true,
        CreatedAt = DateTime.UtcNow
    };

    await db.ExecuteAsync("""
        insert into integrantes (id, id_usuario, cpf, nome, funcao_id, biometria_facial, face_encoding, ativo, created_at)
        values (@Id, @IdUsuario, @Cpf, @Nome, @FuncaoId, @BiometriaFacial, @FaceEncoding, @Ativo, @CreatedAt)
        """, row);

    var saved = await QueryIntegrante(db, row.Id, user.Id);
    return Results.Ok(ToIntegranteResponse(saved!));
}).RequireAuthorization();

api.MapPut("/integrantes/{id}", async (string id, IntegranteUpdate request, HttpContext http, NpgsqlDataSource dataSource) =>
{
    await using var db = await dataSource.OpenConnectionAsync();
    var user = await CurrentUser(http, db);
    if (user is null) return Results.Unauthorized();

    var current = await QueryIntegrante(db, id, user.Id);
    if (current is null) return Results.NotFound(new { detail = "Integrante nao encontrado" });

    var next = current with
    {
        Nome = request.Nome ?? current.Nome,
        FuncaoId = request.FuncaoId ?? current.FuncaoId,
        BiometriaFacial = request.BiometriaFacial ?? current.BiometriaFacial,
        FaceEncoding = request.FaceEncoding?.ToArray() ?? (request.BiometriaFacial is null ? current.FaceEncoding : ImageSignature(request.BiometriaFacial).ToArray()),
        Ativo = request.Ativo ?? current.Ativo,
        UpdatedAt = DateTime.UtcNow
    };

    await db.ExecuteAsync("""
        update integrantes
        set nome = @Nome, funcao_id = @FuncaoId, biometria_facial = @BiometriaFacial,
            face_encoding = @FaceEncoding, ativo = @Ativo, updated_at = @UpdatedAt
        where id = @Id and id_usuario = @IdUsuario
        """, next);

    var saved = await QueryIntegrante(db, id, user.Id);
    return Results.Ok(ToIntegranteResponse(saved!));
}).RequireAuthorization();

api.MapDelete("/integrantes/{id}", async (string id, HttpContext http, NpgsqlDataSource dataSource) =>
{
    await using var db = await dataSource.OpenConnectionAsync();
    var user = await CurrentUser(http, db);
    if (user is null) return Results.Unauthorized();

    await db.ExecuteAsync("""
        update integrantes
        set ativo = false, updated_at = @UpdatedAt
        where id = @Id and id_usuario = @UserId
        """, new { Id = id, UserId = user.Id, UpdatedAt = DateTime.UtcNow });

    return Results.Ok(new { message = "Integrante excluido com sucesso" });
}).RequireAuthorization();

api.MapGet("/integrantes/face-encodings", async (HttpContext http, NpgsqlDataSource dataSource) =>
{
    await using var db = await dataSource.OpenConnectionAsync();
    var user = await CurrentUser(http, db);
    if (user is null) return Results.Unauthorized();

    var rows = await QueryIntegrantes(db, user.Id, onlyActiveWithFaceEncoding: true);
    var integrantes = rows.Select(i => ToIntegranteResponse(i, includeEncoding: true)).ToArray();
    return Results.Ok(new { integrantes, total = integrantes.Length });
}).RequireAuthorization();

api.MapGet("/clientes", async (NpgsqlDataSource dataSource) =>
{
    await using var db = await dataSource.OpenConnectionAsync();
    var rows = await QueryClientes(db, userId: "");
    return Results.Ok(rows.Select(c => ToClienteResponse(c)));
});

api.MapPost("/clientes", async ([FromBody] JsonElement body, NpgsqlDataSource dataSource) =>
{
    await using var db = await dataSource.OpenConnectionAsync();
    var requests = ParseClientePayload(body);
    if (requests.Count == 0)
    {
        return Results.BadRequest(new { detail = "Envie um cliente ou uma lista de clientes no corpo da requisicao." });
    }

    var created = new List<ClienteResponse>();
    var errors = new List<object>();

    foreach (var request in requests)
    {
        var validationError = ValidateCliente(request);
        if (validationError is not null)
        {
            errors.Add(new { id_aprovado = request.IdAprovado, nome = request.Nome, detail = validationError });
            continue;
        }

        var geolocalizacao = request.GetGeolocalizacao()!;
        var row = new ClienteRow
        {
            Id = NewId(),
            IdAprovado = request.IdAprovado.Trim(),
            Nome = request.Nome.Trim(),
            Sigla = request.Sigla.Trim(),
            Latitude = geolocalizacao.Latitude,
            Longitude = geolocalizacao.Longitude,
            Raio = request.Raio,
            CreatedAt = DateTime.UtcNow
        };

        row = await db.QuerySingleAsync<ClienteRow>("""
            insert into clientes (id, id_aprovado, nome, sigla, latitude, longitude, raio, created_at)
            values (@Id, @IdAprovado, @Nome, @Sigla, @Latitude, @Longitude, @Raio, @CreatedAt)
            on conflict (id_aprovado) do update
            set nome = excluded.nome,
                sigla = excluded.sigla,
                latitude = excluded.latitude,
                longitude = excluded.longitude,
                raio = excluded.raio,
                updated_at = now()
            returning id, id_aprovado as IdAprovado, nome, sigla, latitude, longitude, raio,
                      created_at as CreatedAt, updated_at as UpdatedAt
            """, row);

        created.Add(ToClienteResponse(row));
    }

    if (errors.Count > 0)
    {
        Console.WriteLine($"Importacao de clientes recusada: {JsonSerializer.Serialize(errors)}");
        return Results.BadRequest(new { detail = "Alguns clientes possuem dados invalidos.", imported = created.Count, errors });
    }

    return body.ValueKind == JsonValueKind.Array
        ? Results.Ok(new { imported = created.Count, clientes = created })
        : Results.Ok(created[0]);
});

api.MapGet("/clientes/nearby", async (double latitude, double longitude, HttpContext http, NpgsqlDataSource dataSource) =>
{
    await using var db = await dataSource.OpenConnectionAsync();
    var user = await CurrentUser(http, db);
    if (user is null) return Results.Unauthorized();

    var rows = await QueryClientes(db, user.Id);
    var result = rows.Select(c =>
    {
        var distance = DistanceMeters(latitude, longitude, c.Latitude, c.Longitude);
        return ToClienteResponse(c) with { Distancia = distance, DentroDoRaio = distance <= c.Raio };
    }).OrderBy(c => c.Distancia);

    return Results.Ok(result);
}).RequireAuthorization();

api.MapPost("/apontamentos/identificar", async (IdentificacaoRequest request, HttpContext http, NpgsqlDataSource dataSource) =>
{
    await using var db = await dataSource.OpenConnectionAsync();
    var user = await CurrentUser(http, db);
    if (user is null) return Results.Unauthorized();

    var signature = ImageSignature(request.BiometriaFacial);
    var rows = await QueryIntegrantes(db, user.Id, onlyActiveWithFaceEncoding: true);
    var best = rows
        .Select(i => new { Integrante = i, Score = Similarity(i.FaceEncoding ?? Array.Empty<double>(), signature) })
        .OrderByDescending(i => i.Score)
        .FirstOrDefault();

    if (best is null || best.Score < 0.72)
    {
        return Results.Ok(new { integrante = (object?)null, confianca = 0.0, message = "Nenhuma correspondencia encontrada." });
    }

    return Results.Ok(new { integrante = ToIntegranteResponse(best.Integrante), confianca = Math.Round(best.Score, 3) });
}).RequireAuthorization();

api.MapPost("/apontamentos", async (ApontamentoCreate request, HttpContext http, NpgsqlDataSource dataSource) =>
{
    await using var db = await dataSource.OpenConnectionAsync();
    var user = await CurrentUser(http, db);
    if (user is null) return Results.Unauthorized();

    var response = await CreateApontamento(
        db,
        user.Id,
        request.ClienteId,
        request.IntegranteId,
        request.Tipo,
        request.Geolocalizacao,
        request.BiometriaFacial,
        null,
        false,
        false,
        false,
        false,
        request.LocalizacaoStatus,
        request.SolicitacaoAjusteId);
    return response is null ? Results.NotFound(new { detail = "Cliente ou integrante nao encontrado" }) : Results.Ok(response);
}).RequireAuthorization();

api.MapGet("/apontamentos", async (
    DateTime? data_inicio,
    DateTime? data_fim,
    string? cliente_id,
    HttpContext http,
    NpgsqlDataSource dataSource,
    ILogger<Program> logger) =>
{
    try
    {
        await using var db = await dataSource.OpenConnectionAsync();
        var user = await CurrentUser(http, db);
        if (user is null) return Results.Unauthorized();

        var rows = await db.QueryAsync<ApontamentoListRow>("""
            select a.id, a.id_usuario as IdUsuario, a.cliente_id as ClienteId, c.nome as ClienteNome,
                   a.integrante_id as IntegranteId, i.nome as IntegranteNome,
                   a.tipo, a.latitude, a.longitude, a.timestamp, a.dentro_do_raio as DentroDoRaio,
                   a.biometria_verificada as BiometriaVerificada,
                   a.localizacao_status as LocalizacaoStatus,
                   a.solicitacao_ajuste_id as SolicitacaoAjusteId,
                   a.created_at as CreatedAt
            from apontamentos a
            left join clientes c on c.id = a.cliente_id
            left join integrantes i on i.id = a.integrante_id and i.id_usuario = @UserId
            where a.id_usuario = @UserId
              and (cast(@ClienteId as text) is null or a.cliente_id = cast(@ClienteId as text))
              and (cast(@DataInicio as timestamptz) is null or a.timestamp >= cast(@DataInicio as timestamptz))
              and (cast(@DataFim as timestamptz) is null or a.timestamp <= cast(@DataFim as timestamptz))
            order by a.timestamp desc
            limit 1000
            """, new { UserId = user.Id, ClienteId = cliente_id, DataInicio = data_inicio, DataFim = data_fim });

        return Results.Ok(rows.Select(ToApontamentoResponse));
    }
    catch (Exception ex)
    {
        logger.LogError(ex, "Falha ao consultar apontamentos. cliente_id={ClienteId}, data_inicio={DataInicio}, data_fim={DataFim}", cliente_id, data_inicio, data_fim);
        return Results.Problem(
            title: "Falha ao consultar apontamentos",
            detail: ex.Message,
            statusCode: StatusCodes.Status500InternalServerError);
    }
}).RequireAuthorization();

api.MapGet("/apontamentos/sync-cache", async (
    HttpContext http,
    NpgsqlDataSource dataSource,
    ILogger<Program> logger) =>
{
    try
    {
        await using var db = await dataSource.OpenConnectionAsync();
        var user = await CurrentUser(http, db);
        if (user is null) return Results.Unauthorized();

        var totalUsuario = await db.ExecuteScalarAsync<int>(
            "select count(*) from apontamentos where id_usuario = @UserId",
            new { UserId = user.Id });

        var rows = await db.QueryAsync<ApontamentoListRow>("""
            select a.id, a.id_usuario as IdUsuario, a.cliente_id as ClienteId, c.nome as ClienteNome,
                   a.integrante_id as IntegranteId, i.nome as IntegranteNome,
                   a.tipo, a.latitude, a.longitude, a.timestamp, a.dentro_do_raio as DentroDoRaio,
                   a.biometria_verificada as BiometriaVerificada,
                   a.localizacao_status as LocalizacaoStatus,
                   a.solicitacao_ajuste_id as SolicitacaoAjusteId,
                   a.created_at as CreatedAt
            from apontamentos a
            left join clientes c on c.id = a.cliente_id
            left join integrantes i on i.id = a.integrante_id
            where a.id_usuario = @UserId
            order by a.timestamp desc
            limit 5000
            """, new { UserId = user.Id });

        var apontamentos = rows.Select(ToApontamentoResponse).ToList();
        return Results.Ok(new
        {
            user_id = user.Id,
            user_email = user.Email,
            total_usuario = totalUsuario,
            total_retorno = apontamentos.Count,
            apontamentos
        });
    }
    catch (Exception ex)
    {
        logger.LogError(ex, "Falha ao consultar apontamentos para sync-cache.");
        return Results.Problem(
            title: "Falha ao consultar apontamentos para sincronizacao",
            detail: ex.Message,
            statusCode: StatusCodes.Status500InternalServerError);
    }
}).RequireAuthorization();

api.MapGet("/apontamentos/presentes/{clienteId}", async (string clienteId, HttpContext http, NpgsqlDataSource dataSource) =>
{
    await using var db = await dataSource.OpenConnectionAsync();
    var user = await CurrentUser(http, db);
    if (user is null) return Results.Unauthorized();

    var start = DateTime.UtcNow.Hour < 6
        ? DateTime.UtcNow.Date.AddDays(-1).AddHours(22)
        : DateTime.UtcNow.Date;

    var rows = await db.QueryAsync<PresencaRow>("""
        select a.integrante_id as IntegranteId, a.tipo, a.timestamp, a.dentro_do_raio as DentroDoRaio,
               a.biometria_verificada as BiometriaVerificada,
               i.id, i.id_usuario as IdUsuario, i.cpf, i.nome, i.funcao_id as FuncaoId,
               f.funcao as FuncaoNome, i.biometria_facial as BiometriaFacial, i.ativo,
               i.created_at as CreatedAt, i.updated_at as UpdatedAt
        from apontamentos a
        join integrantes i on i.id = a.integrante_id and i.id_usuario = @UserId
        left join funcoes f on f.id = i.funcao_id and f.id_usuario = @UserId
        where a.id_usuario = @UserId and a.cliente_id = @ClienteId and a.timestamp >= @Start
        order by a.timestamp
        """, new { UserId = user.Id, ClienteId = clienteId, Start = start });

    var presence = new Dictionary<string, PresencaRow>();
    foreach (var row in rows)
    {
        if (row.Tipo == "entrada") presence[row.IntegranteId] = row;
        if (row.Tipo == "saida") presence.Remove(row.IntegranteId);
    }

    var result = presence.Values.Select(row => new
    {
        integrante = ToIntegranteResponse(row.ToIntegrante()),
        entrada = row.Timestamp,
        dentro_do_raio = row.DentroDoRaio,
        biometria_verificada = row.BiometriaVerificada
    });

    return Results.Ok(result);
}).RequireAuthorization();

api.MapPost("/sync/apontamentos", async (
    SyncRequest request,
    HttpContext http,
    NpgsqlDataSource dataSource) =>
{
    await using var db = await dataSource.OpenConnectionAsync();
    var user = await CurrentUser(http, db);
    if (user is null) return Results.Unauthorized();

    var results = new List<SyncItemResult>();
    foreach (var item in request.Apontamentos)
    {
        var created = await CreateApontamento(
            db,
            user.Id,
            item.IdCliente,
            item.IdIntegrante,
            item.Tipo,
            item.Geolocalizacao,
            item.BiometriaFacial,
            item.Timestamp,
            item.LivenessVerified,
            item.OfflineFaceVerified,
            item.OfflineDeviceBiometricVerified,
            syncedFromOffline: true,
            item.LocalizacaoStatus,
            item.SolicitacaoAjusteId);

        results.Add(created is null
            ? new SyncItemResult(item.OfflineId, null, "error", "Cliente ou integrante nao encontrado", null, null)
            : new SyncItemResult(item.OfflineId, created.Id, "success", null, created.BiometriaVerificada, created.DentroDoRaio));
    }

    return Results.Ok(new
    {
        total = results.Count,
        synced = results.Count(r => r.Status == "success"),
        errors = results.Count(r => r.Status == "error"),
        results
    });
}).RequireAuthorization();

api.MapPost("/apontamentos/enviar-email", async (
    HttpContext http,
    NpgsqlDataSource dataSource,
    ApontamentoSyncEmailService emailService,
    CancellationToken cancellationToken) =>
{
    await using var db = await dataSource.OpenConnectionAsync();
    var user = await CurrentUser(http, db);
    if (user is null) return Results.Unauthorized();

    var sent = await emailService.SendApontamentosResumoAsync(db, user, cancellationToken);
    return sent
        ? Results.Ok(new { detail = "Resumo enviado por email." })
        : Results.BadRequest(new { detail = "Nao ha apontamentos sincronizados para enviar por email." });
}).RequireAuthorization();

api.MapPost("/solicitacoes-ajuste", async (
    SolicitacaoAjusteCreate request,
    HttpContext http,
    NpgsqlDataSource dataSource,
    LocationAdjustmentEmailService emailService,
    CancellationToken cancellationToken) =>
{
    await using var db = await dataSource.OpenConnectionAsync();
    var user = await CurrentUser(http, db);
    if (user is null) return Results.Unauthorized();

    var cliente = await QueryCliente(db, request.ClienteId, user.Id);
    if (cliente is null) return Results.NotFound(new { detail = "Cliente nao encontrado" });

    var id = NewId();
    var approvalToken = NewToken();
    await db.ExecuteAsync("""
        insert into solicitacoes_ajuste
            (id, id_usuario, cliente_id, latitude_atual, longitude_atual, nova_latitude, nova_longitude, motivo, status, approval_token, created_at)
        values
            (@Id, @UserId, @ClienteId, @LatitudeAtual, @LongitudeAtual, @NovaLatitude, @NovaLongitude, @Motivo, 'pendente', @ApprovalToken, @CreatedAt)
        """, new
    {
        Id = id,
        UserId = user.Id,
        request.ClienteId,
        LatitudeAtual = cliente.Latitude,
        LongitudeAtual = cliente.Longitude,
        NovaLatitude = request.NovaGeolocalizacao.Latitude,
        NovaLongitude = request.NovaGeolocalizacao.Longitude,
        request.Motivo,
        ApprovalToken = approvalToken,
        CreatedAt = DateTime.UtcNow
    });

    await emailService.SendAdjustmentRequestedAsync(user, cliente, id, approvalToken, request.NovaGeolocalizacao, request.Motivo, cancellationToken);

    return Results.Ok(new { id, cliente_nome = cliente.Nome, status = "pendente", approval_token = approvalToken });
}).RequireAuthorization();

api.MapGet("/solicitacoes-ajuste/minhas", async (HttpContext http, NpgsqlDataSource dataSource) =>
{
    await using var db = await dataSource.OpenConnectionAsync();
    var user = await CurrentUser(http, db);
    if (user is null) return Results.Unauthorized();

    var rows = await db.QueryAsync<LocationAdjustmentRow>("""
        select s.id, s.id_usuario as UserId, s.cliente_id as ClienteId,
               s.latitude_atual as LatitudeAtual, s.longitude_atual as LongitudeAtual,
               s.nova_latitude as NovaLatitude, s.nova_longitude as NovaLongitude,
               s.motivo, s.status, s.approval_token as ApprovalToken,
               s.created_at as CreatedAt, s.updated_at as UpdatedAt,
               u.nome as UserName, u.email as UserEmail,
               c.id_aprovado as ClienteIdAprovado, c.nome as ClienteNome, c.sigla as ClienteSigla
        from solicitacoes_ajuste s
        join users u on u.id = s.id_usuario
        join clientes c on c.id = s.cliente_id
        where s.id_usuario = @UserId
        order by s.created_at desc
        limit 100
        """, new { UserId = user.Id });

    return Results.Ok(rows.Select(row => new
    {
        id = row.Id,
        cliente_id = row.ClienteId,
        cliente_nome = row.ClienteNome,
        status = row.Status,
        geolocalizacao_atual = new GeoLocation(row.LatitudeAtual, row.LongitudeAtual),
        nova_geolocalizacao = new GeoLocation(row.NovaLatitude, row.NovaLongitude),
        created_at = row.CreatedAt,
        updated_at = row.UpdatedAt
    }));
}).RequireAuthorization();

api.MapGet("/solicitacoes-ajuste/{id}/aprovar", async (
    string id,
    string token,
    NpgsqlDataSource dataSource,
    LocationAdjustmentEmailService emailService,
    CancellationToken cancellationToken) =>
{
    await using var db = await dataSource.OpenConnectionAsync();
    var result = await DecideSolicitacaoAjuste(db, id, token, "aprovado");
    if (result is null) return Results.NotFound("Solicitacao nao encontrada ou token invalido.");
    await emailService.SendAdjustmentDecisionAsync(result.User, result.Cliente, result.Status, cancellationToken);
    return Results.Content("<h2>Solicitacao aprovada</h2><p>A nova localizacao foi aplicada e os apontamentos pendentes foram aprovados.</p>", "text/html; charset=utf-8");
});

api.MapGet("/solicitacoes-ajuste/{id}/recusar", async (
    string id,
    string token,
    NpgsqlDataSource dataSource,
    LocationAdjustmentEmailService emailService,
    CancellationToken cancellationToken) =>
{
    await using var db = await dataSource.OpenConnectionAsync();
    var result = await DecideSolicitacaoAjuste(db, id, token, "recusado");
    if (result is null) return Results.NotFound("Solicitacao nao encontrada ou token invalido.");
    await emailService.SendAdjustmentDecisionAsync(result.User, result.Cliente, result.Status, cancellationToken);
    return Results.Content("<h2>Solicitacao recusada</h2><p>Os apontamentos vinculados foram marcados como recusados.</p>", "text/html; charset=utf-8");
});

api.MapPost("/solicitacoes-ajuste-batida", async (
    SolicitacaoAjusteBatidaCreate request,
    HttpContext http,
    NpgsqlDataSource dataSource,
    BeatAdjustmentEmailService emailService,
    CancellationToken cancellationToken) =>
{
    await using var db = await dataSource.OpenConnectionAsync();
    var user = await CurrentUser(http, db);
    if (user is null) return Results.Unauthorized();

    var cliente = await QueryCliente(db, request.ClienteId, user.Id);
    if (cliente is null) return Results.NotFound(new { detail = "Cliente nao encontrado" });

    var integrante = await QueryIntegrante(db, request.IntegranteId, user.Id);
    if (integrante is null) return Results.NotFound(new { detail = "Integrante nao encontrado" });

    if (request.Tipo is not ("entrada" or "saida"))
    {
        return Results.BadRequest(new { detail = "Tipo deve ser entrada ou saida." });
    }

    var timestamp = ParseTimestamp(request.Timestamp);
    var id = NewId();
    var approvalToken = NewToken();

    await db.ExecuteAsync("""
        insert into solicitacoes_ajuste_batida
            (id, id_usuario, cliente_id, integrante_id, tipo, timestamp_ajuste, motivo, status, approval_token, created_at)
        values
            (@Id, @UserId, @ClienteId, @IntegranteId, @Tipo, @TimestampAjuste, @Motivo, 'pendente', @ApprovalToken, @CreatedAt)
        """, new
    {
        Id = id,
        UserId = user.Id,
        request.ClienteId,
        request.IntegranteId,
        request.Tipo,
        TimestampAjuste = timestamp,
        request.Motivo,
        ApprovalToken = approvalToken,
        CreatedAt = DateTime.UtcNow
    });

    await emailService.SendBeatAdjustmentRequestedAsync(user, cliente, integrante, id, approvalToken, request.Tipo, timestamp, request.Motivo, cancellationToken);

    return Results.Ok(new { id, status = "pendente" });
}).RequireAuthorization();

api.MapGet("/solicitacoes-ajuste-batida/minhas", async (
    string? status,
    HttpContext http,
    NpgsqlDataSource dataSource) =>
{
    await using var db = await dataSource.OpenConnectionAsync();
    var user = await CurrentUser(http, db);
    if (user is null) return Results.Unauthorized();

    var rows = await db.QueryAsync<BeatAdjustmentRow>("""
        select s.id, s.id_usuario as UserId, s.cliente_id as ClienteId, s.integrante_id as IntegranteId,
               s.tipo, s.timestamp_ajuste as TimestampAjuste, s.motivo, s.status,
               s.approval_token as ApprovalToken, s.apontamento_id as ApontamentoId,
               s.created_at as CreatedAt, s.updated_at as UpdatedAt,
               u.nome as UserName, u.email as UserEmail,
               c.id_aprovado as ClienteIdAprovado, c.nome as ClienteNome, c.sigla as ClienteSigla,
               c.latitude as ClienteLatitude, c.longitude as ClienteLongitude, c.raio as ClienteRaio,
               i.nome as IntegranteNome, i.cpf as IntegranteCpf, i.funcao_id as FuncaoId
        from solicitacoes_ajuste_batida s
        join users u on u.id = s.id_usuario
        join clientes c on c.id = s.cliente_id
        join integrantes i on i.id = s.integrante_id
        where s.id_usuario = @UserId
          and (cast(@Status as text) is null or s.status = @Status)
        order by coalesce(s.decided_at, s.updated_at, s.created_at) desc
        limit 200
        """, new { UserId = user.Id, Status = string.IsNullOrWhiteSpace(status) ? null : status });

    return Results.Ok(rows.Select(row => new
    {
        id = row.Id,
        cliente_id = row.ClienteId,
        cliente_nome = row.ClienteNome,
        cliente_sigla = row.ClienteSigla,
        integrante_id = row.IntegranteId,
        integrante_nome = row.IntegranteNome,
        tipo = row.Tipo,
        timestamp = row.TimestampAjuste,
        motivo = row.Motivo,
        status = row.Status,
        apontamento_id = row.ApontamentoId,
        created_at = row.CreatedAt,
        updated_at = row.UpdatedAt
    }));
}).RequireAuthorization();

api.MapGet("/solicitacoes-ajuste-batida/{id}/aprovar", async (
    string id,
    string token,
    NpgsqlDataSource dataSource,
    BeatAdjustmentEmailService emailService,
    CancellationToken cancellationToken) =>
{
    await using var db = await dataSource.OpenConnectionAsync();
    var result = await DecideSolicitacaoAjusteBatida(db, id, token, "aprovado");
    if (result is null) return Results.NotFound("Solicitacao nao encontrada ou token invalido.");
    await emailService.SendBeatAdjustmentDecisionAsync(result.User, result.Cliente, result.Integrante, result.Status, result.TimestampAjuste, cancellationToken);
    return Results.Content("<h2>Ajuste de batida aprovado</h2><p>A batida foi criada e sera sincronizada no aplicativo.</p>", "text/html; charset=utf-8");
});

api.MapGet("/solicitacoes-ajuste-batida/{id}/recusar", async (
    string id,
    string token,
    NpgsqlDataSource dataSource,
    BeatAdjustmentEmailService emailService,
    CancellationToken cancellationToken) =>
{
    await using var db = await dataSource.OpenConnectionAsync();
    var result = await DecideSolicitacaoAjusteBatida(db, id, token, "recusado");
    if (result is null) return Results.NotFound("Solicitacao nao encontrada ou token invalido.");
    await emailService.SendBeatAdjustmentDecisionAsync(result.User, result.Cliente, result.Integrante, result.Status, result.TimestampAjuste, cancellationToken);
    return Results.Content("<h2>Ajuste de batida recusado</h2><p>A batida solicitada nao foi criada.</p>", "text/html; charset=utf-8");
});

await EnsureRuntimeSchema(app.Services.GetRequiredService<NpgsqlDataSource>());

app.Run();

static async Task EnsureRuntimeSchema(NpgsqlDataSource dataSource)
{
    await using var db = await dataSource.OpenConnectionAsync();
    await db.ExecuteAsync("""
        create table if not exists user_clientes (
            user_id text not null references users(id) on delete cascade,
            cliente_id text not null references clientes(id) on delete cascade,
            created_at timestamptz not null default now(),
            primary key (user_id, cliente_id)
        )
        """);
    await db.ExecuteAsync("create index if not exists ix_user_clientes_user on user_clientes(user_id)");
    await db.ExecuteAsync("create index if not exists ix_user_clientes_cliente on user_clientes(cliente_id)");
    await db.ExecuteAsync("create unique index if not exists ux_clientes_id_aprovado on clientes(id_aprovado)");
    await db.ExecuteAsync("""
        create table if not exists user_devices (
            user_id text not null references users(id) on delete cascade,
            device_id text not null,
            status text not null default 'active',
            blocked_at timestamptz null,
            last_seen_at timestamptz null,
            created_at timestamptz not null default now(),
            updated_at timestamptz null,
            primary key (user_id, device_id)
        )
        """);
    await db.ExecuteAsync("create index if not exists ix_user_devices_user_status on user_devices(user_id, status)");
    await db.ExecuteAsync("alter table apontamentos add column if not exists offline_face_verified boolean not null default false");
    await db.ExecuteAsync("alter table apontamentos add column if not exists offline_device_biometric_verified boolean not null default false");
    await db.ExecuteAsync("alter table apontamentos add column if not exists localizacao_status text not null default 'aprovado'");
    await db.ExecuteAsync("alter table apontamentos add column if not exists solicitacao_ajuste_id text null");
    await db.ExecuteAsync("alter table solicitacoes_ajuste add column if not exists approval_token text null");
    await db.ExecuteAsync("alter table solicitacoes_ajuste add column if not exists decided_at timestamptz null");
    await db.ExecuteAsync("alter table solicitacoes_ajuste add column if not exists decided_by text null");
    await db.ExecuteAsync("create index if not exists ix_apontamentos_solicitacao_status on apontamentos(solicitacao_ajuste_id, localizacao_status)");
    await db.ExecuteAsync("create index if not exists ix_solicitacoes_approval_token on solicitacoes_ajuste(approval_token)");
    await db.ExecuteAsync("""
        create table if not exists solicitacoes_ajuste_batida (
            id text primary key,
            id_usuario text not null references users(id) on delete cascade,
            cliente_id text not null references clientes(id),
            integrante_id text not null references integrantes(id),
            tipo text not null,
            timestamp_ajuste timestamptz not null,
            motivo text,
            status text not null default 'pendente',
            approval_token text,
            apontamento_id text null references apontamentos(id),
            created_at timestamptz not null default now(),
            updated_at timestamptz,
            decided_at timestamptz,
            decided_by text
        )
        """);
    await db.ExecuteAsync("create index if not exists ix_solicitacoes_batida_usuario_status on solicitacoes_ajuste_batida(id_usuario, status)");
    await db.ExecuteAsync("create index if not exists ix_solicitacoes_batida_approval_token on solicitacoes_ajuste_batida(approval_token)");
    await db.ExecuteAsync("""
        create table if not exists password_reset_codes (
            id text primary key,
            user_id text not null references users(id) on delete cascade,
            code text not null,
            created_at timestamptz not null default now(),
            expires_at timestamptz not null,
            consumed_at timestamptz null
        )
        """);
    await db.ExecuteAsync("create index if not exists ix_password_reset_codes_user on password_reset_codes(user_id)");
    await db.ExecuteAsync("create index if not exists ix_password_reset_codes_code on password_reset_codes(code)");
}

static async Task<UserRow?> CurrentUser(HttpContext http, NpgsqlConnection db)
{
    var userId = http.User.FindFirstValue(ClaimTypes.NameIdentifier)
        ?? http.User.FindFirstValue(JwtRegisteredClaimNames.Sub)
        ?? http.User.FindFirstValue("sub");
    var token = BearerToken(http);
    if (string.IsNullOrWhiteSpace(userId) || string.IsNullOrWhiteSpace(token)) return null;

    var deviceId = await db.ExecuteScalarAsync<string?>("""
        select s.device_id
        from sessions s
        join user_devices d on d.user_id = s.user_id and d.device_id = s.device_id
        where s.user_id = @UserId
          and s.token = @Token
          and s.expires_at > now()
          and d.status = 'active'
        """, new { UserId = userId, Token = token });
    if (string.IsNullOrWhiteSpace(deviceId)) return null;

    await db.ExecuteAsync("""
        update user_devices
        set last_seen_at = @Now, updated_at = @Now
        where user_id = @UserId and device_id = @DeviceId
        """, new { UserId = userId, DeviceId = deviceId, Now = DateTime.UtcNow });

    return await db.QuerySingleOrDefaultAsync<UserRow>("""
        select id, nome, email, password_hash as PasswordHash, must_change_password as MustChangePassword,
               ativo, created_at as CreatedAt, updated_at as UpdatedAt
        from users
        where id = @UserId and ativo = true
        """, new { UserId = userId });
}

static async Task<IEnumerable<IntegranteRow>> QueryIntegrantes(NpgsqlConnection db, string userId, bool onlyActiveWithFaceEncoding = false)
{
    return await db.QueryAsync<IntegranteRow>($"""
        select i.id, i.id_usuario as IdUsuario, i.cpf, i.nome, i.funcao_id as FuncaoId,
               f.funcao as FuncaoNome, i.biometria_facial as BiometriaFacial,
               i.face_encoding as FaceEncoding, i.ativo, i.created_at as CreatedAt, i.updated_at as UpdatedAt
        from integrantes i
        left join funcoes f on f.id = i.funcao_id
        where i.id_usuario = @UserId
        {(onlyActiveWithFaceEncoding ? "and i.ativo = true and i.face_encoding is not null" : "")}
        order by i.nome
        """, new { UserId = userId });
}

static async Task<IntegranteRow?> QueryIntegrante(NpgsqlConnection db, string id, string userId)
{
    return await db.QuerySingleOrDefaultAsync<IntegranteRow>("""
        select i.id, i.id_usuario as IdUsuario, i.cpf, i.nome, i.funcao_id as FuncaoId,
               f.funcao as FuncaoNome, i.biometria_facial as BiometriaFacial,
               i.face_encoding as FaceEncoding, i.ativo, i.created_at as CreatedAt, i.updated_at as UpdatedAt
        from integrantes i
        left join funcoes f on f.id = i.funcao_id
        where i.id = @Id and i.id_usuario = @UserId
        """, new { Id = id, UserId = userId });
}

static async Task<IntegranteRow?> QueryIntegranteByIdOrCpf(NpgsqlConnection db, string? id, string cpf, string userId)
{
    return await db.QueryFirstOrDefaultAsync<IntegranteRow>("""
        select i.id, i.id_usuario as IdUsuario, i.cpf, i.nome, i.funcao_id as FuncaoId,
               f.funcao as FuncaoNome, i.biometria_facial as BiometriaFacial,
               i.face_encoding as FaceEncoding, i.ativo, i.created_at as CreatedAt, i.updated_at as UpdatedAt
        from integrantes i
        left join funcoes f on f.id = i.funcao_id
        where i.id_usuario = @UserId
          and ((@Id is not null and i.id = @Id) or i.cpf = @Cpf)
        order by case when @Id is not null and i.id = @Id then 0 else 1 end
        limit 1
        """, new { Id = string.IsNullOrWhiteSpace(id) ? null : id, Cpf = cpf, UserId = userId });
}

static async Task<IReadOnlyList<ClienteRow>> QueryClientes(NpgsqlConnection db, string userId)
{
    var rows = await db.QueryAsync<ClienteRow>("""
        select id, id_aprovado as IdAprovado, nome, sigla, latitude, longitude, raio,
               created_at as CreatedAt, updated_at as UpdatedAt
        from clientes
        order by nome
        """);

    return rows.ToArray();
}

static async Task<ClienteRow?> QueryCliente(NpgsqlConnection db, string id, string userId)
{
    return await db.QuerySingleOrDefaultAsync<ClienteRow>("""
        select id, id_aprovado as IdAprovado, nome, sigla, latitude, longitude, raio,
               created_at as CreatedAt, updated_at as UpdatedAt
        from clientes
        where id = @Id
        """, new { Id = id });
}

static async Task<ApontamentoResponse?> CreateApontamento(
    NpgsqlConnection db,
    string userId,
    string clienteId,
    string integranteId,
    string tipo,
    GeoLocation geo,
    string? biometria,
    string? timestamp,
    bool liveness,
    bool offlineFaceVerified,
    bool offlineDeviceBiometric,
    bool syncedFromOffline = false,
    string? localizacaoStatus = null,
    string? solicitacaoAjusteId = null)
{
    var cliente = await QueryCliente(db, clienteId, userId);
    var integrante = await QueryIntegrante(db, integranteId, userId);
    if (cliente is null || integrante is null) return null;

    var distance = DistanceMeters(geo.Latitude, geo.Longitude, cliente.Latitude, cliente.Longitude);
    var dentroDoRaio = distance <= cliente.Raio;
    var biometriaVerificada = false;
    var apontamentoStatus = NormalizeLocationStatus(localizacaoStatus);
    if (!string.IsNullOrWhiteSpace(biometria))
    {
        biometriaVerificada = Similarity(integrante.FaceEncoding ?? Array.Empty<double>(), ImageSignature(biometria)) >= 0.72
            || offlineFaceVerified;
    }

    var row = new ApontamentoListRow
    {
        Id = NewId(),
        IdUsuario = userId,
        ClienteId = clienteId,
        ClienteNome = cliente.Nome,
        IntegranteId = integranteId,
        IntegranteNome = integrante.Nome,
        Tipo = tipo,
        Latitude = geo.Latitude,
        Longitude = geo.Longitude,
        Timestamp = ParseTimestamp(timestamp),
        DentroDoRaio = dentroDoRaio,
        BiometriaVerificada = biometriaVerificada,
        LocalizacaoStatus = apontamentoStatus,
        SolicitacaoAjusteId = solicitacaoAjusteId,
        CreatedAt = DateTime.UtcNow
    };

    await db.ExecuteAsync("""
        insert into apontamentos
            (id, id_usuario, cliente_id, integrante_id, tipo, latitude, longitude, timestamp,
             dentro_do_raio, biometria_verificada, liveness_verificado,
             offline_face_verified, offline_device_biometric_verified, synced_from_offline,
             localizacao_status, solicitacao_ajuste_id, created_at)
        values
            (@Id, @IdUsuario, @ClienteId, @IntegranteId, @Tipo, @Latitude, @Longitude, @Timestamp,
             @DentroDoRaio, @BiometriaVerificada, @Liveness, @OfflineFaceVerified, @OfflineDeviceBiometric,
             @SyncedFromOffline, @LocalizacaoStatus, @SolicitacaoAjusteId, @CreatedAt)
        """, new
    {
        row.Id,
        row.IdUsuario,
        row.ClienteId,
        row.IntegranteId,
        row.Tipo,
        row.Latitude,
        row.Longitude,
        row.Timestamp,
        row.DentroDoRaio,
        row.BiometriaVerificada,
        Liveness = liveness,
        OfflineFaceVerified = offlineFaceVerified,
        OfflineDeviceBiometric = offlineDeviceBiometric,
        SyncedFromOffline = syncedFromOffline,
        row.LocalizacaoStatus,
        row.SolicitacaoAjusteId,
        row.CreatedAt
    });

    return ToApontamentoResponse(row);
}

static string NormalizeLocationStatus(string? status)
{
    return status is "pendente_aprovacao" or "recusado" or "aprovado"
        ? status
        : "aprovado";
}

static DateTime ParseTimestamp(string? timestamp)
{
    return string.IsNullOrWhiteSpace(timestamp)
        ? DateTime.UtcNow
        : DateTime.Parse(timestamp).ToUniversalTime();
}

static string? ResolvePublicBackendUrl(string contentRootPath)
{
    var envValue = Environment.GetEnvironmentVariable("EXPO_PUBLIC_BACKEND_URL");
    if (!string.IsNullOrWhiteSpace(envValue)) return envValue;

    var candidates = new[]
    {
        Path.Combine(contentRootPath, ".env"),
        Path.Combine(contentRootPath, "..", "app", ".env"),
        Path.Combine(contentRootPath, "app", ".env"),
        Path.Combine(Directory.GetCurrentDirectory(), ".env"),
        Path.Combine(Directory.GetCurrentDirectory(), "..", "app", ".env")
    };

    foreach (var candidate in candidates.Select(Path.GetFullPath).Distinct(StringComparer.OrdinalIgnoreCase))
    {
        var value = ReadDotEnvValue(candidate, "EXPO_PUBLIC_BACKEND_URL");
        if (!string.IsNullOrWhiteSpace(value)) return value;
    }

    return null;
}

static string? ReadDotEnvValue(string path, string key)
{
    if (!File.Exists(path)) return null;

    foreach (var rawLine in File.ReadLines(path))
    {
        var line = rawLine.Trim();
        if (line.Length == 0 || line.StartsWith('#')) continue;

        var separatorIndex = line.IndexOf('=');
        if (separatorIndex <= 0) continue;

        var name = line[..separatorIndex].Trim();
        if (!string.Equals(name, key, StringComparison.Ordinal)) continue;

        return line[(separatorIndex + 1)..].Trim().Trim('"', '\'');
    }

    return null;
}

static string FirstNonBlank(params string?[] values)
{
    return values.FirstOrDefault(value => !string.IsNullOrWhiteSpace(value)) ?? "http://localhost:5000";
}

static string NormalizePublicBaseUrl(string value)
{
    var normalized = value.Trim().TrimEnd('/');
    return normalized.EndsWith("/api", StringComparison.OrdinalIgnoreCase)
        ? normalized[..^4]
        : normalized;
}

static string CreateToken(string userId, string deviceId, string secret, int hours)
{
    var claims = new[]
    {
        new Claim(JwtRegisteredClaimNames.Sub, userId),
        new Claim(ClaimTypes.NameIdentifier, userId),
        new Claim("device_id", deviceId)
    };
    var credentials = new SigningCredentials(new SymmetricSecurityKey(Encoding.UTF8.GetBytes(secret)), SecurityAlgorithms.HmacSha256);
    var token = new JwtSecurityToken(claims: claims, expires: DateTime.UtcNow.AddHours(hours), signingCredentials: credentials);
    return new JwtSecurityTokenHandler().WriteToken(token);
}

static string? BearerToken(HttpContext http)
{
    var header = http.Request.Headers.Authorization.ToString();
    return header.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase) ? header["Bearer ".Length..] : null;
}

static string NewId() => Guid.NewGuid().ToString();
static string NewToken() => WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(32));

static async Task<LocationAdjustmentDecisionResult?> DecideSolicitacaoAjuste(
    NpgsqlConnection db,
    string id,
    string token,
    string decision)
{
    var row = await db.QuerySingleOrDefaultAsync<LocationAdjustmentRow>("""
        select s.id, s.id_usuario as UserId, s.cliente_id as ClienteId,
               s.latitude_atual as LatitudeAtual, s.longitude_atual as LongitudeAtual,
               s.nova_latitude as NovaLatitude, s.nova_longitude as NovaLongitude,
               s.motivo, s.status, s.approval_token as ApprovalToken,
               s.created_at as CreatedAt, s.updated_at as UpdatedAt,
               u.nome as UserName, u.email as UserEmail,
               c.id_aprovado as ClienteIdAprovado, c.nome as ClienteNome, c.sigla as ClienteSigla
        from solicitacoes_ajuste s
        join users u on u.id = s.id_usuario
        join clientes c on c.id = s.cliente_id
        where s.id = @Id and s.approval_token = @Token
        """, new { Id = id, Token = token });

    if (row is null) return null;

    var status = decision == "aprovado" ? "aprovado" : "recusado";
    var apontamentoStatus = status == "aprovado" ? "aprovado" : "recusado";
    var now = DateTime.UtcNow;

    await using var tx = await db.BeginTransactionAsync();
    if (status == "aprovado")
    {
        await db.ExecuteAsync("""
            update clientes
            set latitude = @Latitude, longitude = @Longitude, updated_at = @Now
            where id = @ClienteId
            """, new { Latitude = row.NovaLatitude, Longitude = row.NovaLongitude, Now = now, row.ClienteId }, tx);
    }

    await db.ExecuteAsync("""
        update solicitacoes_ajuste
        set status = @Status, updated_at = @Now, decided_at = @Now, decided_by = 'email'
        where id = @Id
        """, new { Status = status, Now = now, row.Id }, tx);

    await db.ExecuteAsync("""
        update apontamentos
        set localizacao_status = @ApontamentoStatus
        where solicitacao_ajuste_id = @SolicitacaoId and localizacao_status = 'pendente_aprovacao'
        """, new { ApontamentoStatus = apontamentoStatus, SolicitacaoId = row.Id }, tx);

    await tx.CommitAsync();

    var user = new UserRow { Id = row.UserId, Nome = row.UserName, Email = row.UserEmail, Ativo = true };
    var cliente = new ClienteRow
    {
        Id = row.ClienteId,
        IdAprovado = row.ClienteIdAprovado,
        Nome = row.ClienteNome,
        Sigla = row.ClienteSigla,
        Latitude = row.NovaLatitude,
        Longitude = row.NovaLongitude
    };
    return new LocationAdjustmentDecisionResult(user, cliente, status);
}

static async Task<BeatAdjustmentDecisionResult?> DecideSolicitacaoAjusteBatida(
    NpgsqlConnection db,
    string id,
    string token,
    string decision)
{
    var row = await db.QuerySingleOrDefaultAsync<BeatAdjustmentRow>("""
        select s.id, s.id_usuario as UserId, s.cliente_id as ClienteId, s.integrante_id as IntegranteId,
               s.tipo, s.timestamp_ajuste as TimestampAjuste, s.motivo, s.status,
               s.approval_token as ApprovalToken, s.apontamento_id as ApontamentoId,
               s.created_at as CreatedAt, s.updated_at as UpdatedAt,
               u.nome as UserName, u.email as UserEmail,
               c.id_aprovado as ClienteIdAprovado, c.nome as ClienteNome, c.sigla as ClienteSigla,
               c.latitude as ClienteLatitude, c.longitude as ClienteLongitude, c.raio as ClienteRaio,
               i.nome as IntegranteNome, i.cpf as IntegranteCpf, i.funcao_id as FuncaoId
        from solicitacoes_ajuste_batida s
        join users u on u.id = s.id_usuario
        join clientes c on c.id = s.cliente_id
        join integrantes i on i.id = s.integrante_id
        where s.id = @Id and s.approval_token = @Token
        """, new { Id = id, Token = token });

    if (row is null) return null;

    var status = decision == "aprovado" ? "aprovado" : "recusado";
    var now = DateTime.UtcNow;
    string? apontamentoId = row.ApontamentoId;

    if (status == "aprovado" && string.IsNullOrWhiteSpace(apontamentoId))
    {
        var created = await CreateApontamento(
            db,
            row.UserId,
            row.ClienteId,
            row.IntegranteId,
            row.Tipo,
            new GeoLocation(row.ClienteLatitude, row.ClienteLongitude),
            null,
            row.TimestampAjuste.ToString("O", CultureInfo.InvariantCulture),
            liveness: false,
            offlineFaceVerified: false,
            offlineDeviceBiometric: false,
            syncedFromOffline: false,
            localizacaoStatus: "aprovado",
            solicitacaoAjusteId: null);
        apontamentoId = created?.Id;
    }

    await db.ExecuteAsync("""
        update solicitacoes_ajuste_batida
        set status = @Status, apontamento_id = @ApontamentoId, decided_at = @Now, decided_by = 'admin-email', updated_at = @Now
        where id = @Id
        """, new { Id = id, Status = status, ApontamentoId = apontamentoId, Now = now });

    var user = new UserRow { Id = row.UserId, Nome = row.UserName, Email = row.UserEmail, Ativo = true };
    var cliente = new ClienteRow
    {
        Id = row.ClienteId,
        IdAprovado = row.ClienteIdAprovado,
        Nome = row.ClienteNome,
        Sigla = row.ClienteSigla,
        Latitude = row.ClienteLatitude,
        Longitude = row.ClienteLongitude,
        Raio = row.ClienteRaio
    };
    var integrante = new IntegranteRow
    {
        Id = row.IntegranteId,
        IdUsuario = row.UserId,
        Nome = row.IntegranteNome,
        Cpf = row.IntegranteCpf,
        FuncaoId = row.FuncaoId,
        Ativo = true
    };
    return new BeatAdjustmentDecisionResult(user, cliente, integrante, status, row.TimestampAjuste);
}

static string GenerateTemporaryPassword()
{
    const string upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
    const string lower = "abcdefghijkmnopqrstuvwxyz";
    const string digits = "23456789";
    const string all = upper + lower + digits;

    var chars = new List<char>
    {
        PickChar(upper),
        PickChar(lower),
        PickChar(digits)
    };

    while (chars.Count < 12)
    {
        chars.Add(PickChar(all));
    }

    for (var i = chars.Count - 1; i > 0; i--)
    {
        var j = RandomNumberGenerator.GetInt32(i + 1);
        (chars[i], chars[j]) = (chars[j], chars[i]);
    }

    return new string(chars.ToArray());
}

static string GeneratePasswordResetCode()
{
    const string digits = "0123456789";
    return new string(Enumerable.Range(0, 6).Select(_ => PickChar(digits)).ToArray());
}

static char PickChar(string source) => source[RandomNumberGenerator.GetInt32(source.Length)];

static IReadOnlyList<ClienteCreate> ParseClientePayload(JsonElement body)
{
    if (body.ValueKind == JsonValueKind.Array)
    {
        return body.EnumerateArray()
            .Where(item => item.ValueKind == JsonValueKind.Object)
            .Select(ParseClienteObject)
            .ToArray();
    }

    if (body.ValueKind == JsonValueKind.Object)
    {
        return [ParseClienteObject(body)];
    }

    return [];
}

static ClienteCreate ParseClienteObject(JsonElement item)
{
    var latitude = ReadDouble(item, "latitude", "lat");
    var longitude = ReadDouble(item, "longitude", "lng", "lon");

    if (TryGetProperty(item, out var geo, "geolocalizacao", "geolocalização", "localizacao", "localização", "geo") &&
        geo.ValueKind == JsonValueKind.Object)
    {
        latitude ??= ReadDouble(geo, "latitude", "lat");
        longitude ??= ReadDouble(geo, "longitude", "lng", "lon");
    }

    return new ClienteCreate(
        IdAprovado: ReadString(item, "id_aprovado", "idAprovado", "codigo", "código", "cod", "id") ?? "",
        Nome: ReadString(item, "nome", "name", "cliente") ?? "",
        Sigla: ReadString(item, "sigla", "apelido") ?? "",
        Geolocalizacao: latitude.HasValue && longitude.HasValue ? new GeoLocation(latitude.Value, longitude.Value) : null,
        Raio: ReadDouble(item, "raio", "radius") ?? 0,
        Latitude: latitude,
        Longitude: longitude);
}

static bool TryGetProperty(JsonElement item, out JsonElement value, params string[] names)
{
    foreach (var property in item.EnumerateObject())
    {
        if (names.Any(name => string.Equals(property.Name, name, StringComparison.OrdinalIgnoreCase)))
        {
            value = property.Value;
            return true;
        }
    }

    value = default;
    return false;
}

static string? ReadString(JsonElement item, params string[] names)
{
    if (!TryGetProperty(item, out var value, names))
    {
        return null;
    }

    return value.ValueKind switch
    {
        JsonValueKind.String => value.GetString()?.Trim(),
        JsonValueKind.Number => value.GetRawText(),
        JsonValueKind.True => "true",
        JsonValueKind.False => "false",
        _ => null
    };
}

static double? ReadDouble(JsonElement item, params string[] names)
{
    if (!TryGetProperty(item, out var value, names))
    {
        return null;
    }

    if (value.ValueKind == JsonValueKind.Number && value.TryGetDouble(out var number))
    {
        return number;
    }

    if (value.ValueKind == JsonValueKind.String)
    {
        var text = value.GetString()?.Trim();
        if (string.IsNullOrWhiteSpace(text))
        {
            return null;
        }

        text = text.Replace(',', '.');
        if (double.TryParse(text, NumberStyles.Float, CultureInfo.InvariantCulture, out var parsed))
        {
            return parsed;
        }
    }

    return null;
}

static string? ValidateCliente(ClienteCreate request)
{
    if (string.IsNullOrWhiteSpace(request.IdAprovado)) return "Informe id_aprovado.";
    if (string.IsNullOrWhiteSpace(request.Nome)) return "Informe nome.";
    if (string.IsNullOrWhiteSpace(request.Sigla)) return "Informe sigla.";
    if (request.Raio <= 0) return "Informe raio maior que zero.";

    var geolocalizacao = request.GetGeolocalizacao();
    if (geolocalizacao is null) return "Informe geolocalizacao.latitude/geolocalizacao.longitude ou latitude/longitude.";
    if (geolocalizacao.Latitude is < -90 or > 90) return "Latitude invalida.";
    if (geolocalizacao.Longitude is < -180 or > 180) return "Longitude invalida.";

    return null;
}

static double DistanceMeters(double lat1, double lon1, double lat2, double lon2)
{
    const double earth = 6371000;
    var dLat = ToRadians(lat2 - lat1);
    var dLon = ToRadians(lon2 - lon1);
    var a = Math.Sin(dLat / 2) * Math.Sin(dLat / 2) +
            Math.Cos(ToRadians(lat1)) * Math.Cos(ToRadians(lat2)) *
            Math.Sin(dLon / 2) * Math.Sin(dLon / 2);
    return earth * 2 * Math.Atan2(Math.Sqrt(a), Math.Sqrt(1 - a));
}

static double ToRadians(double degrees) => degrees * Math.PI / 180;

static IReadOnlyList<double> ImageSignature(string base64)
{
    var normalized = base64.Contains(',') ? base64[(base64.IndexOf(',') + 1)..] : base64;
    using var sha = SHA256.Create();
    var hash = sha.ComputeHash(Encoding.UTF8.GetBytes(normalized));
    return hash.Select(b => b / 255d).ToArray();
}

static double Similarity(IReadOnlyList<double> known, IReadOnlyList<double> unknown)
{
    if (known.Count == 0 || unknown.Count == 0) return 0;
    var len = Math.Min(known.Count, unknown.Count);
    var sum = 0d;
    for (var i = 0; i < len; i++)
    {
        var diff = known[i] - unknown[i];
        sum += diff * diff;
    }
    var distance = Math.Sqrt(sum / len);
    return Math.Clamp(1 - distance, 0, 1);
}

static IReadOnlyList<(string Nome, double Valor)> DefaultFuncoes() =>
[
    ("Encarregado", 0),
    ("Motorista", 0),
    ("Operador", 0),
    ("Ajudante", 0)
];

static async Task<IReadOnlyList<FuncaoRow>> QueryFuncoes(NpgsqlConnection db, string userId, IDbTransaction? transaction = null)
{
    var rows = await db.QueryAsync<FuncaoRow>("""
        select id, id_usuario as IdUsuario, funcao, valor, created_at as CreatedAt, updated_at as UpdatedAt
        from funcoes
        where id_usuario = @UserId
        order by funcao
        """, new { UserId = userId }, transaction);

    return rows.ToArray();
}

static async Task<IReadOnlyList<FuncaoRow>> EnsureDefaultFuncoes(NpgsqlConnection db, string userId, IDbTransaction? transaction = null)
{
    var current = await QueryFuncoes(db, userId, transaction);
    if (current.Count > 0) return current;

    var now = DateTime.UtcNow;
    foreach (var (nome, valor) in DefaultFuncoes())
    {
        await db.ExecuteAsync("""
            insert into funcoes (id, id_usuario, funcao, valor, created_at)
            values (@Id, @UserId, @Funcao, @Valor, @CreatedAt)
            """, new
        {
            Id = NewId(),
            UserId = userId,
            Funcao = nome,
            Valor = valor,
            CreatedAt = now
        }, transaction);
    }

    return await QueryFuncoes(db, userId, transaction);
}

static async Task ReplaceFuncoes(NpgsqlConnection db, string userId, IReadOnlyList<FuncaoCreate> funcoes, IDbTransaction? transaction = null)
{
    await db.ExecuteAsync("delete from funcoes where id_usuario = @UserId", new { UserId = userId }, transaction);

    foreach (var funcao in funcoes.Where(f => !string.IsNullOrWhiteSpace(f.Funcao)))
    {
        await db.ExecuteAsync("""
            insert into funcoes (id, id_usuario, funcao, valor, created_at)
            values (@Id, @UserId, @Funcao, @Valor, @CreatedAt)
            """, new
        {
            Id = NewId(),
            UserId = userId,
            Funcao = funcao.Funcao.Trim(),
            funcao.Valor,
            CreatedAt = DateTime.UtcNow
        }, transaction);
    }
}

static async Task AssignUserCliente(NpgsqlConnection db, string userId, string clienteId, IDbTransaction? transaction = null)
{
    await db.ExecuteAsync("""
        insert into user_clientes (user_id, cliente_id, created_at)
        values (@UserId, @ClienteId, @CreatedAt)
        on conflict (user_id, cliente_id) do nothing
        """, new { UserId = userId, ClienteId = clienteId, CreatedAt = DateTime.UtcNow }, transaction);
}

static async Task ReplaceUserClientes(NpgsqlConnection db, string userId, IReadOnlyList<string> clienteIds, IDbTransaction? transaction = null)
{
    await db.ExecuteAsync("delete from user_clientes where user_id = @UserId", new { UserId = userId }, transaction);

    foreach (var clienteId in clienteIds.Where(id => !string.IsNullOrWhiteSpace(id)).Distinct())
    {
        await AssignUserCliente(db, userId, clienteId, transaction);
    }
}

static async Task<DeviceLoginResult> RegisterDeviceLogin(NpgsqlConnection db, string userId, string deviceId)
{
    var currentStatus = await db.ExecuteScalarAsync<string?>("""
        select status
        from user_devices
        where user_id = @UserId and device_id = @DeviceId
        """, new { UserId = userId, DeviceId = deviceId });

    var activeOtherDevices = (await db.QueryAsync<string>("""
        select device_id
        from user_devices
        where user_id = @UserId and device_id <> @DeviceId and status = 'active'
        """, new { UserId = userId, DeviceId = deviceId })).ToArray();

    var now = DateTime.UtcNow;
    await db.ExecuteAsync("""
        update user_devices
        set status = 'blocked', blocked_at = @Now, updated_at = @Now
        where user_id = @UserId and device_id <> @DeviceId and status = 'active'
        """, new { UserId = userId, DeviceId = deviceId, Now = now });

    await db.ExecuteAsync("""
        insert into user_devices (user_id, device_id, status, last_seen_at, created_at, updated_at)
        values (@UserId, @DeviceId, 'active', @Now, @Now, @Now)
        on conflict (user_id, device_id) do update set
            status = 'active',
            blocked_at = null,
            last_seen_at = excluded.last_seen_at,
            updated_at = excluded.updated_at
        """, new { UserId = userId, DeviceId = deviceId, Now = now });

    return new DeviceLoginResult(
        PreviousDeviceBlocked: activeOtherDevices.Length > 0,
        CurrentDeviceWasBlocked: string.Equals(currentStatus, "blocked", StringComparison.OrdinalIgnoreCase));
}

static UserResponse ToUserResponse(
    UserRow row,
    IReadOnlyList<FuncaoRow>? funcoes = null,
    IReadOnlyList<ClienteRow>? clientes = null) => new(
    row.Id,
    row.Nome,
    row.Email,
    row.MustChangePassword,
    row.Ativo,
    row.CreatedAt,
    row.UpdatedAt,
    funcoes?.Select(ToFuncaoResponse).ToArray(),
    clientes?.Select(ToClienteResponse).ToArray());

static FuncaoResponse ToFuncaoResponse(FuncaoRow row) => new(row.Id, row.Funcao, row.Valor, row.CreatedAt, row.UpdatedAt);

static IntegranteResponse ToIntegranteResponse(IntegranteRow row, bool includeEncoding = false) => new(
    row.Id,
    row.IdUsuario,
    row.Cpf,
    row.Nome,
    row.FuncaoId,
    row.FuncaoNome,
    row.BiometriaFacial,
    row.Ativo,
    row.CreatedAt,
    row.UpdatedAt,
    includeEncoding ? row.FaceEncoding : null);

static ClienteResponse ToClienteResponse(ClienteRow row) => new(
    row.Id,
    row.IdAprovado,
    row.Nome,
    row.Sigla,
    new GeoLocation(row.Latitude, row.Longitude),
    row.Raio,
    row.CreatedAt,
    row.UpdatedAt,
    null,
    null);

static ApontamentoResponse ToApontamentoResponse(ApontamentoListRow row) => new(
    row.Id,
    row.IdUsuario,
    row.ClienteId,
    row.ClienteNome,
    row.IntegranteId,
    row.IntegranteNome,
    row.Tipo,
    new GeoLocation(row.Latitude, row.Longitude),
    row.Timestamp,
    row.DentroDoRaio,
    row.BiometriaVerificada,
    row.LocalizacaoStatus,
    row.SolicitacaoAjusteId,
    row.CreatedAt);

public sealed class UserRow
{
    public string Id { get; set; } = "";
    public string Nome { get; set; } = "";
    public string Email { get; set; } = "";
    public string PasswordHash { get; set; } = "";
    public bool MustChangePassword { get; set; }
    public bool Ativo { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }
}

public sealed class PasswordResetCodeRow
{
    public string Id { get; set; } = "";
    public string UserId { get; set; } = "";
    public string Nome { get; set; } = "";
    public string Email { get; set; } = "";
    public string PasswordHash { get; set; } = "";
    public bool MustChangePassword { get; set; }
    public bool Ativo { get; set; }
    public string Code { get; set; } = "";
    public DateTime UserCreatedAt { get; set; }
    public DateTime? UserUpdatedAt { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime ExpiresAt { get; set; }
    public DateTime? ConsumedAt { get; set; }
}

public sealed class FuncaoRow
{
    public string Id { get; set; } = "";
    public string IdUsuario { get; set; } = "";
    public string Funcao { get; set; } = "";
    public double Valor { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }
}

public sealed record IntegranteRow
{
    public string Id { get; set; } = "";
    public string IdUsuario { get; set; } = "";
    public string Cpf { get; set; } = "";
    public string Nome { get; set; } = "";
    public string FuncaoId { get; set; } = "";
    public string? FuncaoNome { get; set; }
    public string? BiometriaFacial { get; set; }
    public double[]? FaceEncoding { get; set; }
    public bool Ativo { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }
}

public sealed class ClienteRow
{
    public string Id { get; set; } = "";
    public string IdAprovado { get; set; } = "";
    public string Nome { get; set; } = "";
    public string Sigla { get; set; } = "";
    public double Latitude { get; set; }
    public double Longitude { get; set; }
    public double Raio { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }
}

public sealed class ApontamentoListRow
{
    public string Id { get; set; } = "";
    public string IdUsuario { get; set; } = "";
    public string ClienteId { get; set; } = "";
    public string? ClienteNome { get; set; }
    public string IntegranteId { get; set; } = "";
    public string? IntegranteNome { get; set; }
    public string Tipo { get; set; } = "";
    public double Latitude { get; set; }
    public double Longitude { get; set; }
    public DateTime Timestamp { get; set; }
    public bool DentroDoRaio { get; set; }
    public bool BiometriaVerificada { get; set; }
    public string LocalizacaoStatus { get; set; } = "aprovado";
    public string? SolicitacaoAjusteId { get; set; }
    public DateTime CreatedAt { get; set; }
}

public sealed class PresencaRow
{
    public string IntegranteId { get; set; } = "";
    public string Tipo { get; set; } = "";
    public DateTime Timestamp { get; set; }
    public bool DentroDoRaio { get; set; }
    public bool BiometriaVerificada { get; set; }
    public string Id { get; set; } = "";
    public string IdUsuario { get; set; } = "";
    public string Cpf { get; set; } = "";
    public string Nome { get; set; } = "";
    public string FuncaoId { get; set; } = "";
    public string? FuncaoNome { get; set; }
    public string? BiometriaFacial { get; set; }
    public bool Ativo { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }

    public IntegranteRow ToIntegrante() => new()
    {
        Id = Id,
        IdUsuario = IdUsuario,
        Cpf = Cpf,
        Nome = Nome,
        FuncaoId = FuncaoId,
        FuncaoNome = FuncaoNome,
        BiometriaFacial = BiometriaFacial,
        Ativo = Ativo,
        CreatedAt = CreatedAt,
        UpdatedAt = UpdatedAt
    };
}

public sealed class LocationAdjustmentRow
{
    public string Id { get; set; } = "";
    public string UserId { get; set; } = "";
    public string ClienteId { get; set; } = "";
    public double LatitudeAtual { get; set; }
    public double LongitudeAtual { get; set; }
    public double NovaLatitude { get; set; }
    public double NovaLongitude { get; set; }
    public string? Motivo { get; set; }
    public string Status { get; set; } = "pendente";
    public string? ApprovalToken { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }
    public string UserName { get; set; } = "";
    public string UserEmail { get; set; } = "";
    public string ClienteIdAprovado { get; set; } = "";
    public string ClienteNome { get; set; } = "";
    public string ClienteSigla { get; set; } = "";
}

public sealed record LocationAdjustmentDecisionResult(UserRow User, ClienteRow Cliente, string Status);

public sealed class BeatAdjustmentRow
{
    public string Id { get; set; } = "";
    public string UserId { get; set; } = "";
    public string ClienteId { get; set; } = "";
    public string IntegranteId { get; set; } = "";
    public string Tipo { get; set; } = "";
    public DateTime TimestampAjuste { get; set; }
    public string? Motivo { get; set; }
    public string Status { get; set; } = "pendente";
    public string? ApprovalToken { get; set; }
    public string? ApontamentoId { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }
    public string UserName { get; set; } = "";
    public string UserEmail { get; set; } = "";
    public string ClienteIdAprovado { get; set; } = "";
    public string ClienteNome { get; set; } = "";
    public string ClienteSigla { get; set; } = "";
    public double ClienteLatitude { get; set; }
    public double ClienteLongitude { get; set; }
    public double ClienteRaio { get; set; }
    public string IntegranteNome { get; set; } = "";
    public string IntegranteCpf { get; set; } = "";
    public string FuncaoId { get; set; } = "";
}

public sealed record BeatAdjustmentDecisionResult(
    UserRow User,
    ClienteRow Cliente,
    IntegranteRow Integrante,
    string Status,
    DateTime TimestampAjuste);

public sealed class ApontamentoEmailRow
{
    public string ClienteSigla { get; set; } = "";
    public string IntegranteId { get; set; } = "";
    public string IntegranteNome { get; set; } = "";
    public string FuncaoNome { get; set; } = "";
    public decimal Valor { get; set; }
    public string Tipo { get; set; } = "";
    public DateTime Timestamp { get; set; }
    public string LocalizacaoStatus { get; set; } = "aprovado";
}

public sealed class ApontamentoEmailSummaryRow
{
    public string ClienteSigla { get; set; } = "";
    public DateTime Data { get; set; }
    public string IntegranteNome { get; set; } = "";
    public string FuncaoNome { get; set; } = "";
    public string Entrada { get; set; } = "";
    public string Saida { get; set; } = "";
    public string TotalHoras { get; set; } = "";
    public string Valor { get; set; } = "";
    public string LocalizacaoStatus { get; set; } = "";
}

public sealed class ApontamentoSyncEmailService
{
    private readonly EmailOptions _emailOptions;
    private readonly ILogger<ApontamentoSyncEmailService> _logger;

    public ApontamentoSyncEmailService(IOptions<EmailOptions> emailOptions, ILogger<ApontamentoSyncEmailService> logger)
    {
        _emailOptions = emailOptions.Value;
        _logger = logger;
    }

    public async Task<bool> SendApontamentosResumoAsync(
        NpgsqlConnection db,
        UserRow user,
        CancellationToken cancellationToken)
    {
        if (!_emailOptions.Enabled) return false;

        try
        {
            var rows = (await db.QueryAsync<ApontamentoEmailRow>("""
                select c.sigla as ClienteSigla,
                       i.id as IntegranteId,
                       i.nome as IntegranteNome,
                       f.funcao as FuncaoNome,
                       f.valor as Valor,
                       a.tipo as Tipo,
                       a.timestamp as Timestamp,
                       a.localizacao_status as LocalizacaoStatus
                from apontamentos a
                join clientes c on c.id = a.cliente_id
                join integrantes i on i.id = a.integrante_id
                join funcoes f on f.id = i.funcao_id
                where a.id_usuario = @UserId
                order by a.timestamp desc, c.sigla, i.nome
                limit 5000
                """, new { UserId = user.Id })).ToList();

            if (rows.Count == 0) return false;

            var culture = CultureInfo.GetCultureInfo("pt-BR");
            var summaryRows = AgruparApontamentosPorJornada(rows)
                .Select(group => ToEmailSummaryRow(group, culture))
                .OrderByDescending(row => row.Data)
                .ThenBy(row => row.ClienteSigla)
                .ThenBy(row => row.IntegranteNome)
                .ToList();

            var body = $"""
            <h2>Resumo de apontamentos</h2>
            <p>O resumo dos apontamentos sincronizados do usuario <strong>{Html(user.Nome)}</strong> esta no arquivo Excel em anexo.</p>
            <p>Total de linha(s): <strong>{summaryRows.Count}</strong></p>
            """;

            var attachment = BuildApontamentosXlsx(summaryRows, culture);
            await SendAsync(user.Email, "Resumo de apontamentos", body, attachment, "resumo-apontamentos.xlsx", cancellationToken);
            return true;
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Falha ao enviar email de resumo de apontamentos para {Email}", user.Email);
            return false;
        }
    }

    private async Task SendAsync(
        string to,
        string subject,
        string body,
        byte[] attachmentBytes,
        string attachmentName,
        CancellationToken cancellationToken)
    {
        using var message = new MailMessage
        {
            From = new MailAddress(_emailOptions.FromAddress, _emailOptions.FromName),
            Subject = subject,
            Body = body,
            IsBodyHtml = true
        };
        message.To.Add(to);
        using var attachmentStream = new MemoryStream(attachmentBytes);
        message.Attachments.Add(new Attachment(
            attachmentStream,
            attachmentName,
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"));

        using var client = new SmtpClient(_emailOptions.Smtp.Host, _emailOptions.Smtp.Port)
        {
            EnableSsl = _emailOptions.Smtp.EnableSsl
        };

        if (!string.IsNullOrWhiteSpace(_emailOptions.Smtp.UserName))
        {
            client.Credentials = new NetworkCredential(_emailOptions.Smtp.UserName, _emailOptions.Smtp.Password);
        }

        await client.SendMailAsync(message, cancellationToken);
    }

    private static IReadOnlyList<IReadOnlyList<ApontamentoEmailRow>> AgruparApontamentosPorJornada(IReadOnlyList<ApontamentoEmailRow> rows)
    {
        var jornadas = new List<IReadOnlyList<ApontamentoEmailRow>>();
        var abertas = new Dictionary<string, (DateTime Inicio, List<ApontamentoEmailRow> Registros)>();
        var limiteJornada = TimeSpan.FromHours(18);

        foreach (var row in rows.OrderBy(row => row.Timestamp))
        {
            var key = $"{row.ClienteSigla}|{row.IntegranteId}";
            if (!abertas.TryGetValue(key, out var jornada) ||
                row.Timestamp - jornada.Inicio > limiteJornada)
            {
                jornada = (row.Timestamp, new List<ApontamentoEmailRow>());
                abertas[key] = jornada;
                jornadas.Add(jornada.Registros);
            }

            jornada.Registros.Add(row);
        }

        return jornadas;
    }

    private static ApontamentoEmailSummaryRow ToEmailSummaryRow(IReadOnlyList<ApontamentoEmailRow> group, CultureInfo culture)
    {
        var entrada = group.Where(row => row.Tipo == "entrada").OrderBy(row => row.Timestamp).FirstOrDefault();
        var saida = group.Where(row => row.Tipo == "saida").OrderByDescending(row => row.Timestamp).FirstOrDefault();
        DateTime? entradaAberta = null;
        var totalHoras = 0d;
        var saldoAberto = 0;

        foreach (var row in group.OrderBy(row => row.Timestamp))
        {
            if (row.Tipo == "entrada")
            {
                entradaAberta = row.Timestamp;
                saldoAberto++;
            }
            else if (row.Tipo == "saida" && entradaAberta is not null)
            {
                var diff = row.Timestamp - entradaAberta.Value;
                if (diff.TotalMinutes > 0) totalHoras += diff.TotalHours;
                entradaAberta = null;
                saldoAberto--;
            }
            else if (row.Tipo == "saida")
            {
                saldoAberto--;
            }
        }

        var first = group[0];
        var batidasImpares = group.Count % 2 != 0 || saldoAberto != 0;
        if (batidasImpares)
        {
            totalHoras = 0;
        }

        var statuses = group.Select(row => row.LocalizacaoStatus).Distinct().ToList();
        if (batidasImpares && !statuses.Contains("pendente_aprovacao"))
        {
            statuses.Add("pendente_aprovacao");
        }
        var status = string.Join(", ", statuses);

        return new ApontamentoEmailSummaryRow
        {
            ClienteSigla = first.ClienteSigla,
            Data = (entrada ?? first).Timestamp.ToLocalTime().Date,
            IntegranteNome = first.IntegranteNome,
            FuncaoNome = first.FuncaoNome,
            Entrada = entrada?.Timestamp.ToLocalTime().ToString("HH:mm", culture) ?? "-",
            Saida = saida?.Timestamp.ToLocalTime().ToString("HH:mm", culture) ?? "-",
            TotalHoras = totalHoras.ToString("0.##", culture),
            Valor = batidasImpares ? 0d.ToString("C", culture) : first.Valor.ToString("C", culture),
            LocalizacaoStatus = status
        };
    }

    private static byte[] BuildApontamentosXlsx(IReadOnlyList<ApontamentoEmailSummaryRow> rows, CultureInfo culture)
    {
        using var stream = new MemoryStream();
        using (var archive = new ZipArchive(stream, ZipArchiveMode.Create, leaveOpen: true))
        {
            AddZipEntry(archive, "[Content_Types].xml", """
            <?xml version="1.0" encoding="UTF-8"?>
            <Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
              <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
              <Default Extension="xml" ContentType="application/xml"/>
              <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
              <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
              <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
            </Types>
            """);
            AddZipEntry(archive, "_rels/.rels", """
            <?xml version="1.0" encoding="UTF-8"?>
            <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
              <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
            </Relationships>
            """);
            AddZipEntry(archive, "xl/workbook.xml", """
            <?xml version="1.0" encoding="UTF-8"?>
            <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
              <sheets>
                <sheet name="Apontamentos" sheetId="1" r:id="rId1"/>
              </sheets>
            </workbook>
            """);
            AddZipEntry(archive, "xl/_rels/workbook.xml.rels", """
            <?xml version="1.0" encoding="UTF-8"?>
            <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
              <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
              <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
            </Relationships>
            """);
            AddZipEntry(archive, "xl/styles.xml", """
            <?xml version="1.0" encoding="UTF-8"?>
            <styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
              <fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
              <fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
              <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
              <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
              <cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0"/></cellXfs>
            </styleSheet>
            """);

            var headers = new[]
            {
                "Cliente", "Data", "Integrante", "Funcao", "Entrada", "Saida", "Total de horas", "Valor", "Status localizacao"
            };
            var sheet = new StringBuilder();
            sheet.Append("""
            <?xml version="1.0" encoding="UTF-8"?>
            <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
              <sheetViews><sheetView workbookViewId="0"/></sheetViews>
              <sheetFormatPr defaultRowHeight="15"/>
              <cols>
                <col min="1" max="1" width="14" customWidth="1"/>
                <col min="2" max="2" width="12" customWidth="1"/>
                <col min="3" max="3" width="32" customWidth="1"/>
                <col min="4" max="4" width="26" customWidth="1"/>
                <col min="5" max="6" width="12" customWidth="1"/>
                <col min="7" max="9" width="18" customWidth="1"/>
              </cols>
              <sheetData>
            """);
            sheet.Append(Row(1, headers, header: true));

            for (var i = 0; i < rows.Count; i++)
            {
                var row = rows[i];
                sheet.Append(Row(i + 2, new[]
                {
                    row.ClienteSigla,
                    row.Data.ToString("dd/MM/yyyy", culture),
                    row.IntegranteNome,
                    row.FuncaoNome,
                    row.Entrada,
                    row.Saida,
                    row.TotalHoras,
                    row.Valor,
                    row.LocalizacaoStatus
                }));
            }

            sheet.Append("""
              </sheetData>
              <autoFilter ref="A1:I1"/>
            </worksheet>
            """);
            AddZipEntry(archive, "xl/worksheets/sheet1.xml", sheet.ToString());
        }

        return stream.ToArray();
    }

    private static string Row(int rowNumber, IReadOnlyList<string> values, bool header = false)
    {
        var builder = new StringBuilder();
        builder.Append(CultureInfo.InvariantCulture, $"<row r=\"{rowNumber}\">");
        for (var i = 0; i < values.Count; i++)
        {
            builder.Append(Cell(rowNumber, i + 1, values[i], header));
        }
        builder.Append("</row>");
        return builder.ToString();
    }

    private static string Cell(int rowNumber, int columnNumber, string value, bool header)
    {
        var reference = $"{ColumnName(columnNumber)}{rowNumber}";
        var style = header ? " s=\"1\"" : "";
        return $"<c r=\"{reference}\" t=\"inlineStr\"{style}><is><t>{Xml(value)}</t></is></c>";
    }

    private static string ColumnName(int columnNumber)
    {
        var dividend = columnNumber;
        var columnName = "";
        while (dividend > 0)
        {
            var modulo = (dividend - 1) % 26;
            columnName = Convert.ToChar('A' + modulo) + columnName;
            dividend = (dividend - modulo) / 26;
        }
        return columnName;
    }

    private static void AddZipEntry(ZipArchive archive, string name, string content)
    {
        var entry = archive.CreateEntry(name, CompressionLevel.Fastest);
        using var writer = new StreamWriter(entry.Open(), new UTF8Encoding(false));
        writer.Write(content.Trim());
    }

    private static string Html(string value) => WebUtility.HtmlEncode(value);
    private static string Xml(string value) => WebUtility.HtmlEncode(value);
}

public sealed class LocationAdjustmentEmailService
{
    private readonly EmailOptions _emailOptions;
    private readonly LocationAdjustmentOptions _options;
    private readonly ILogger<LocationAdjustmentEmailService> _logger;

    public LocationAdjustmentEmailService(
        IOptions<EmailOptions> emailOptions,
        IOptions<LocationAdjustmentOptions> options,
        ILogger<LocationAdjustmentEmailService> logger)
    {
        _emailOptions = emailOptions.Value;
        _options = options.Value;
        _logger = logger;
    }

    public async Task SendAdjustmentRequestedAsync(
        UserRow user,
        ClienteRow cliente,
        string solicitacaoId,
        string token,
        GeoLocation novaLocalizacao,
        string? motivo,
        CancellationToken cancellationToken)
    {
        if (!_emailOptions.Enabled || string.IsNullOrWhiteSpace(_options.AdminEmail)) return;

        var baseUrl = _options.PublicBaseUrl.TrimEnd('/');
        var approveUrl = $"{baseUrl}/api/solicitacoes-ajuste/{solicitacaoId}/aprovar?token={Uri.EscapeDataString(token)}";
        var rejectUrl = $"{baseUrl}/api/solicitacoes-ajuste/{solicitacaoId}/recusar?token={Uri.EscapeDataString(token)}";
        var mapUrl = $"https://www.google.com/maps?q={novaLocalizacao.Latitude.ToString(CultureInfo.InvariantCulture)},{novaLocalizacao.Longitude.ToString(CultureInfo.InvariantCulture)}";

        var body = $"""
        <h2>Solicitacao de ajuste de localizacao</h2>
        <p><strong>Usuario:</strong> {Html(user.Nome)} ({Html(user.Email)})</p>
        <p><strong>Cliente:</strong> {Html(cliente.Nome)} - {Html(cliente.Sigla)} / {Html(cliente.IdAprovado)}</p>
        <p><strong>Localizacao atual:</strong> {cliente.Latitude}, {cliente.Longitude}</p>
        <p><strong>Nova localizacao:</strong> {novaLocalizacao.Latitude}, {novaLocalizacao.Longitude}</p>
        <p><strong>Motivo:</strong> {Html(motivo ?? "Nao informado")}</p>
        <p><a href="{Html(mapUrl)}">Consultar nova localizacao no mapa</a></p>
        <p>
          <a href="{Html(approveUrl)}" style="display:inline-block;padding:12px 18px;background:#2e7d32;color:#fff;text-decoration:none;border-radius:6px;">Aprovar</a>
          <a href="{Html(rejectUrl)}" style="display:inline-block;padding:12px 18px;background:#c62828;color:#fff;text-decoration:none;border-radius:6px;margin-left:8px;">Recusar</a>
        </p>
        """;

        await SendAsync(_options.AdminEmail, "Aprovacao de ajuste de localizacao", body, cancellationToken);
    }

    public async Task SendAdjustmentDecisionAsync(UserRow user, ClienteRow cliente, string status, CancellationToken cancellationToken)
    {
        if (!_emailOptions.Enabled) return;

        var subject = status == "aprovado" ? "Ajuste de localizacao aprovado" : "Ajuste de localizacao recusado";
        var body = $"""
        <h2>{Html(subject)}</h2>
        <p>O ajuste de localizacao do cliente <strong>{Html(cliente.Nome)}</strong> foi <strong>{Html(status)}</strong>.</p>
        """;

        await SendAsync(user.Email, subject, body, cancellationToken);
    }

    private async Task SendAsync(string to, string subject, string body, CancellationToken cancellationToken)
    {
        try
        {
            using var message = new MailMessage
            {
                From = new MailAddress(_emailOptions.FromAddress, _emailOptions.FromName),
                Subject = subject,
                Body = body,
                IsBodyHtml = true
            };
            message.To.Add(to);

            using var client = new SmtpClient(_emailOptions.Smtp.Host, _emailOptions.Smtp.Port)
            {
                EnableSsl = _emailOptions.Smtp.EnableSsl
            };

            if (!string.IsNullOrWhiteSpace(_emailOptions.Smtp.UserName))
            {
                client.Credentials = new NetworkCredential(_emailOptions.Smtp.UserName, _emailOptions.Smtp.Password);
            }

            await client.SendMailAsync(message, cancellationToken);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Falha ao enviar email de ajuste de localizacao para {Email}", to);
        }
    }

    private static string Html(string value) => WebUtility.HtmlEncode(value);
}

public sealed class BeatAdjustmentEmailService
{
    private readonly EmailOptions _emailOptions;
    private readonly LocationAdjustmentOptions _options;
    private readonly ILogger<BeatAdjustmentEmailService> _logger;

    public BeatAdjustmentEmailService(
        IOptions<EmailOptions> emailOptions,
        IOptions<LocationAdjustmentOptions> options,
        ILogger<BeatAdjustmentEmailService> logger)
    {
        _emailOptions = emailOptions.Value;
        _options = options.Value;
        _logger = logger;
    }

    public async Task SendBeatAdjustmentRequestedAsync(
        UserRow user,
        ClienteRow cliente,
        IntegranteRow integrante,
        string solicitacaoId,
        string token,
        string tipo,
        DateTime timestamp,
        string? motivo,
        CancellationToken cancellationToken)
    {
        if (!_emailOptions.Enabled || string.IsNullOrWhiteSpace(_options.AdminEmail)) return;

        var baseUrl = _options.PublicBaseUrl.TrimEnd('/');
        var approveUrl = $"{baseUrl}/api/solicitacoes-ajuste-batida/{solicitacaoId}/aprovar?token={Uri.EscapeDataString(token)}";
        var rejectUrl = $"{baseUrl}/api/solicitacoes-ajuste-batida/{solicitacaoId}/recusar?token={Uri.EscapeDataString(token)}";
        var horario = timestamp.ToLocalTime().ToString("dd/MM/yyyy HH:mm", CultureInfo.GetCultureInfo("pt-BR"));

        var body = $"""
        <h2>Solicitacao de ajuste de batida</h2>
        <p><strong>Usuario:</strong> {Html(user.Nome)} ({Html(user.Email)})</p>
        <p><strong>Cliente:</strong> {Html(cliente.Nome)} - {Html(cliente.Sigla)} / {Html(cliente.IdAprovado)}</p>
        <p><strong>Integrante:</strong> {Html(integrante.Nome)} - CPF {Html(integrante.Cpf)}</p>
        <p><strong>Batida solicitada:</strong> {Html(tipo)} em {Html(horario)}</p>
        <p><strong>Motivo:</strong> {Html(motivo ?? "Nao informado")}</p>
        <p>
          <a href="{Html(approveUrl)}" style="display:inline-block;padding:12px 18px;background:#2e7d32;color:#fff;text-decoration:none;border-radius:6px;">Aprovar</a>
          <a href="{Html(rejectUrl)}" style="display:inline-block;padding:12px 18px;background:#c62828;color:#fff;text-decoration:none;border-radius:6px;margin-left:8px;">Recusar</a>
        </p>
        """;

        await SendAsync(_options.AdminEmail, "Aprovacao de ajuste de batida", body, cancellationToken);
    }

    public async Task SendBeatAdjustmentDecisionAsync(
        UserRow user,
        ClienteRow cliente,
        IntegranteRow integrante,
        string status,
        DateTime timestamp,
        CancellationToken cancellationToken)
    {
        if (!_emailOptions.Enabled) return;

        var subject = status == "aprovado" ? "Ajuste de batida aprovado" : "Ajuste de batida recusado";
        var horario = timestamp.ToLocalTime().ToString("dd/MM/yyyy HH:mm", CultureInfo.GetCultureInfo("pt-BR"));
        var body = $"""
        <h2>{Html(subject)}</h2>
        <p>O ajuste de batida do cliente <strong>{Html(cliente.Nome)}</strong> para o integrante <strong>{Html(integrante.Nome)}</strong> foi <strong>{Html(status)}</strong>.</p>
        <p><strong>Horario solicitado:</strong> {Html(horario)}</p>
        """;

        await SendAsync(user.Email, subject, body, cancellationToken);
    }

    private async Task SendAsync(string to, string subject, string body, CancellationToken cancellationToken)
    {
        try
        {
            using var message = new MailMessage
            {
                From = new MailAddress(_emailOptions.FromAddress, _emailOptions.FromName),
                Subject = subject,
                Body = body,
                IsBodyHtml = true
            };
            message.To.Add(to);

            using var client = new SmtpClient(_emailOptions.Smtp.Host, _emailOptions.Smtp.Port)
            {
                EnableSsl = _emailOptions.Smtp.EnableSsl
            };

            if (!string.IsNullOrWhiteSpace(_emailOptions.Smtp.UserName))
            {
                client.Credentials = new NetworkCredential(_emailOptions.Smtp.UserName, _emailOptions.Smtp.Password);
            }

            await client.SendMailAsync(message, cancellationToken);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Falha ao enviar email de ajuste de batida para {Email}", to);
        }
    }

    private static string Html(string value) => WebUtility.HtmlEncode(value);
}

public sealed class UserNotificationEmailService
{
    private readonly EmailOptions _emailOptions;
    private readonly AppLinksOptions _appLinksOptions;
    private readonly ILogger<UserNotificationEmailService> _logger;

    public UserNotificationEmailService(
        IOptions<EmailOptions> emailOptions,
        IOptions<AppLinksOptions> appLinksOptions,
        ILogger<UserNotificationEmailService> logger)
    {
        _emailOptions = emailOptions.Value;
        _appLinksOptions = appLinksOptions.Value;
        _logger = logger;
    }

    public async Task<bool> SendUserRegisteredAsync(
        UserRow user,
        string temporaryPassword,
        string? urlAndroid,
        string? urlIos,
        CancellationToken cancellationToken)
    {
        if (!_emailOptions.Enabled)
        {
            return false;
        }

        if (string.IsNullOrWhiteSpace(_emailOptions.FromAddress) ||
            string.IsNullOrWhiteSpace(_emailOptions.Smtp.Host))
        {
            _logger.LogWarning("Email de cadastro nao enviado. Configure Email:FromAddress e Email:Smtp:Host.");
            return false;
        }

        var androidUrl = FirstValidUrl(urlAndroid, _appLinksOptions.UrlAndroid);
        var iosUrl = FirstValidUrl(urlIos, _appLinksOptions.UrlIos);

        try
        {
            using var message = new MailMessage
            {
                From = new MailAddress(_emailOptions.FromAddress, _emailOptions.FromName),
                Subject = "Acesso ao aplicativo Equipe Externa",
                Body = BuildRegisteredUserEmail(user, temporaryPassword, androidUrl, iosUrl),
                IsBodyHtml = true
            };
            message.To.Add(new MailAddress(user.Email, user.Nome));

            using var client = new SmtpClient(_emailOptions.Smtp.Host, _emailOptions.Smtp.Port)
            {
                EnableSsl = _emailOptions.Smtp.EnableSsl
            };

            if (!string.IsNullOrWhiteSpace(_emailOptions.Smtp.UserName))
            {
                client.Credentials = new NetworkCredential(_emailOptions.Smtp.UserName, _emailOptions.Smtp.Password);
            }

            await client.SendMailAsync(message, cancellationToken);
            return true;
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Falha ao enviar email de cadastro para {Email}", user.Email);
            return false;
        }
    }

    public async Task<bool> SendPasswordResetCodeAsync(
        UserRow user,
        string code,
        DateTime expiresAt,
        CancellationToken cancellationToken)
    {
        if (!_emailOptions.Enabled)
        {
            return false;
        }

        if (string.IsNullOrWhiteSpace(_emailOptions.FromAddress) ||
            string.IsNullOrWhiteSpace(_emailOptions.Smtp.Host))
        {
            _logger.LogWarning("Email de recuperacao nao enviado. Configure Email:FromAddress e Email:Smtp:Host.");
            return false;
        }

        try
        {
            using var message = new MailMessage
            {
                From = new MailAddress(_emailOptions.FromAddress, _emailOptions.FromName),
                Subject = "Codigo de recuperacao de senha",
                Body = BuildPasswordResetEmail(user, code, expiresAt),
                IsBodyHtml = true
            };
            message.To.Add(new MailAddress(user.Email, user.Nome));

            using var client = new SmtpClient(_emailOptions.Smtp.Host, _emailOptions.Smtp.Port)
            {
                EnableSsl = _emailOptions.Smtp.EnableSsl
            };

            if (!string.IsNullOrWhiteSpace(_emailOptions.Smtp.UserName))
            {
                client.Credentials = new NetworkCredential(_emailOptions.Smtp.UserName, _emailOptions.Smtp.Password);
            }

            await client.SendMailAsync(message, cancellationToken);
            return true;
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Falha ao enviar codigo de recuperacao para {Email}", user.Email);
            return false;
        }
    }

    private static string? FirstValidUrl(params string?[] urls)
    {
        foreach (var url in urls)
        {
            if (Uri.TryCreate(url, UriKind.Absolute, out var parsed) &&
                (parsed.Scheme == Uri.UriSchemeHttp || parsed.Scheme == Uri.UriSchemeHttps))
            {
                return parsed.ToString();
            }
        }

        return null;
    }

    private static string BuildRegisteredUserEmail(UserRow user, string temporaryPassword, string? androidUrl, string? iosUrl)
    {
        var buttons = new StringBuilder();
        AppendStoreBadge(buttons, androidUrl, "GET IT ON", "Google Play", "&#9654;");
        AppendStoreBadge(buttons, iosUrl, "Download on", "App Store", "&#63743;");

        var downloadSection = buttons.Length > 0
            ? $"""
              <p style="margin:24px 0 12px;color:#283237;font-size:15px;">Baixe o aplicativo no seu dispositivo:</p>
              <div style="margin:0 0 24px;">{buttons}</div>
              """
            : """
              <p style="margin:24px 0;color:#59656b;font-size:14px;">O link de download sera enviado assim que estiver disponivel.</p>
              """;

        return $"""
        <!doctype html>
        <html lang="pt-BR">
        <body style="margin:0;padding:0;background:#f4f7f6;font-family:Arial,Helvetica,sans-serif;color:#1f2a2e;">
          <div style="max-width:640px;margin:0 auto;padding:28px 16px;">
            <div style="background:#ffffff;border:1px solid #dfe7e3;border-radius:8px;padding:28px;">
              <h1 style="margin:0 0 12px;color:#004d43;font-size:22px;">Seu acesso foi criado</h1>
              <p style="margin:0 0 18px;font-size:15px;line-height:1.5;">Ola, {Html(user.Nome)}. Use os dados abaixo para acessar o aplicativo Equipe Externa.</p>

              <div style="background:#eef5df;border:1px solid #d9e8c4;border-radius:8px;padding:16px;margin:18px 0;">
                <p style="margin:0 0 8px;font-size:14px;"><strong>E-mail:</strong> {Html(user.Email)}</p>
                <p style="margin:0;font-size:14px;"><strong>Senha temporaria:</strong> {Html(temporaryPassword)}</p>
              </div>

              <p style="margin:0;color:#59656b;font-size:14px;line-height:1.5;">Por seguranca, o aplicativo solicitara a troca da senha no primeiro acesso.</p>
              {downloadSection}
            </div>
          </div>
        </body>
        </html>
        """;
    }

    private static string BuildPasswordResetEmail(UserRow user, string code, DateTime expiresAt)
    {
        var expiresText = expiresAt.ToLocalTime().ToString("dd/MM/yyyy HH:mm", CultureInfo.GetCultureInfo("pt-BR"));

        return $"""
        <!doctype html>
        <html lang="pt-BR">
        <body style="margin:0;padding:0;background:#f4f7f6;font-family:Arial,Helvetica,sans-serif;color:#1f2a2e;">
          <div style="max-width:640px;margin:0 auto;padding:28px 16px;">
            <div style="background:#ffffff;border:1px solid #dfe7e3;border-radius:8px;padding:28px;">
              <h1 style="margin:0 0 12px;color:#004d43;font-size:22px;">Recuperacao de senha</h1>
              <p style="margin:0 0 18px;font-size:15px;line-height:1.5;">Ola, {Html(user.Nome)}. Use o codigo abaixo para definir uma nova senha no aplicativo.</p>

              <div style="background:#eef5df;border:1px solid #d9e8c4;border-radius:8px;padding:20px;margin:18px 0;text-align:center;">
                <p style="margin:0 0 8px;font-size:13px;color:#59656b;">Codigo de recuperacao</p>
                <p style="margin:0;font-size:32px;letter-spacing:8px;font-weight:bold;color:#004d43;">{Html(code)}</p>
              </div>

              <p style="margin:0;color:#59656b;font-size:14px;line-height:1.5;">Este codigo expira em <strong>{Html(expiresText)}</strong>.</p>
              <p style="margin:16px 0 0;color:#59656b;font-size:14px;line-height:1.5;">Se voce nao solicitou a troca de senha, pode ignorar este email.</p>
            </div>
          </div>
        </body>
        </html>
        """;
    }

    private static void AppendStoreBadge(StringBuilder buttons, string? url, string caption, string storeName, string iconHtml)
    {
        if (string.IsNullOrWhiteSpace(url))
        {
            return;
        }

        buttons.Append($"""
        <a href="{Html(url)}" target="_blank" style="display:inline-block;width:224px;margin:0 10px 10px 0;padding:8px 12px;background:#111111;color:#ffffff;text-decoration:none;border-radius:8px;border:1px solid #303030;font-family:Arial,Helvetica,sans-serif;">
          <span style="display:inline-block;width:42px;height:42px;margin-right:10px;color:#ffffff;text-align:center;line-height:42px;font-size:28px;vertical-align:middle;">{iconHtml}</span>
          <span style="display:inline-block;vertical-align:middle;line-height:1.05;">
            <span style="display:block;color:#ffffff;font-size:10px;letter-spacing:.4px;text-transform:uppercase;">{Html(caption)}</span>
            <span style="display:block;color:#ffffff;font-size:25px;font-weight:bold;">{Html(storeName)}</span>
          </span>
        </a>
        """);
    }

    private static string Html(string value) => WebUtility.HtmlEncode(value);
}

public sealed class EmailOptions
{
    public bool Enabled { get; set; }
    public string FromName { get; set; } = "Equipe Externa";
    public string FromAddress { get; set; } = "";
    public SmtpOptions Smtp { get; set; } = new();
}

public sealed class LocationAdjustmentOptions
{
    public string AdminEmail { get; set; } = "";
    public string PublicBaseUrl { get; set; } = "http://localhost:5000";
}

public sealed class SmtpOptions
{
    public string Host { get; set; } = "";
    public int Port { get; set; } = 587;
    public string UserName { get; set; } = "";
    public string Password { get; set; } = "";
    public bool EnableSsl { get; set; } = true;
}

public sealed class AppLinksOptions
{
    public string? UrlAndroid { get; set; }
    public string? UrlIos { get; set; }
}

public record GeoLocation(
    [property: JsonPropertyName("latitude")] double Latitude,
    [property: JsonPropertyName("longitude")] double Longitude);

public record UserCreate(
    [property: JsonPropertyName("nome")] string Nome,
    [property: JsonPropertyName("email")] string Email,
    [property: JsonPropertyName("funcoes")] IReadOnlyList<FuncaoCreate>? Funcoes = null,
    [property: JsonPropertyName("cliente_ids")] IReadOnlyList<string>? ClienteIds = null,
    [property: JsonPropertyName("url_android")] string? UrlAndroid = null,
    [property: JsonPropertyName("url_ios")] string? UrlIos = null);

public record LoginRequest(
    [property: JsonPropertyName("email")] string Email,
    [property: JsonPropertyName("password")] string Password,
    [property: JsonPropertyName("device_id")] string DeviceId);

public record DeviceLoginResult(
    bool PreviousDeviceBlocked,
    bool CurrentDeviceWasBlocked);

public record ChangePasswordRequest(
    [property: JsonPropertyName("current_password")] string CurrentPassword,
    [property: JsonPropertyName("new_password")] string NewPassword);

public record ForgotPasswordRequest(
    [property: JsonPropertyName("email")] string Email);

public record ResetPasswordRequest(
    [property: JsonPropertyName("token")] string Token,
    [property: JsonPropertyName("new_password")] string NewPassword);

public record UserAuthorizationUpdate(
    [property: JsonPropertyName("funcoes")] IReadOnlyList<FuncaoCreate>? Funcoes = null,
    [property: JsonPropertyName("cliente_ids")] IReadOnlyList<string>? ClienteIds = null);

public record UserResponse(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("nome")] string Nome,
    [property: JsonPropertyName("email")] string Email,
    [property: JsonPropertyName("must_change_password")] bool MustChangePassword,
    [property: JsonPropertyName("ativo")] bool Ativo,
    [property: JsonPropertyName("created_at")] DateTime CreatedAt,
    [property: JsonPropertyName("updated_at")] DateTime? UpdatedAt,
    [property: JsonPropertyName("funcoes")] IReadOnlyList<FuncaoResponse>? Funcoes = null,
    [property: JsonPropertyName("clientes")] IReadOnlyList<ClienteResponse>? Clientes = null);

public record FuncaoCreate(
    [property: JsonPropertyName("funcao")] string Funcao,
    [property: JsonPropertyName("valor")] double Valor);

public record FuncaoResponse(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("funcao")] string Funcao,
    [property: JsonPropertyName("valor")] double Valor,
    [property: JsonPropertyName("created_at")] DateTime CreatedAt,
    [property: JsonPropertyName("updated_at")] DateTime? UpdatedAt);

public record IntegranteCreate(
    [property: JsonPropertyName("id")] string? Id,
    [property: JsonPropertyName("cpf")] string Cpf,
    [property: JsonPropertyName("nome")] string Nome,
    [property: JsonPropertyName("funcao_id")] string FuncaoId,
    [property: JsonPropertyName("biometria_facial")] string? BiometriaFacial,
    [property: JsonPropertyName("face_encoding")] IReadOnlyList<double>? FaceEncoding = null);

public record IntegranteUpdate(
    [property: JsonPropertyName("nome")] string? Nome,
    [property: JsonPropertyName("funcao_id")] string? FuncaoId,
    [property: JsonPropertyName("biometria_facial")] string? BiometriaFacial,
    [property: JsonPropertyName("ativo")] bool? Ativo,
    [property: JsonPropertyName("face_encoding")] IReadOnlyList<double>? FaceEncoding = null);

public record IntegranteResponse(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("id_usuario")] string IdUsuario,
    [property: JsonPropertyName("cpf")] string Cpf,
    [property: JsonPropertyName("nome")] string Nome,
    [property: JsonPropertyName("funcao_id")] string FuncaoId,
    [property: JsonPropertyName("funcao_nome")] string? FuncaoNome,
    [property: JsonPropertyName("biometria_facial")] string? BiometriaFacial,
    [property: JsonPropertyName("ativo")] bool Ativo,
    [property: JsonPropertyName("created_at")] DateTime CreatedAt,
    [property: JsonPropertyName("updated_at")] DateTime? UpdatedAt,
    [property: JsonPropertyName("face_encoding")] IReadOnlyList<double>? FaceEncoding = null);

public record ClienteCreate(
    [property: JsonPropertyName("id_aprovado")] string IdAprovado,
    [property: JsonPropertyName("nome")] string Nome,
    [property: JsonPropertyName("sigla")] string Sigla,
    [property: JsonPropertyName("geolocalizacao")] GeoLocation? Geolocalizacao,
    [property: JsonPropertyName("raio")] double Raio,
    [property: JsonPropertyName("latitude")] double? Latitude = null,
    [property: JsonPropertyName("longitude")] double? Longitude = null)
{
    public GeoLocation? GetGeolocalizacao()
    {
        if (Geolocalizacao is not null)
        {
            return Geolocalizacao;
        }

        return Latitude.HasValue && Longitude.HasValue
            ? new GeoLocation(Latitude.Value, Longitude.Value)
            : null;
    }
}

public record ClienteResponse(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("id_aprovado")] string IdAprovado,
    [property: JsonPropertyName("nome")] string Nome,
    [property: JsonPropertyName("sigla")] string Sigla,
    [property: JsonPropertyName("geolocalizacao")] GeoLocation Geolocalizacao,
    [property: JsonPropertyName("raio")] double Raio,
    [property: JsonPropertyName("created_at")] DateTime CreatedAt,
    [property: JsonPropertyName("updated_at")] DateTime? UpdatedAt,
    [property: JsonPropertyName("distancia")] double? Distancia,
    [property: JsonPropertyName("dentro_do_raio")] bool? DentroDoRaio);

public record IdentificacaoRequest([property: JsonPropertyName("biometria_facial")] string BiometriaFacial);

public record ApontamentoCreate(
    [property: JsonPropertyName("cliente_id")] string ClienteId,
    [property: JsonPropertyName("integrante_id")] string IntegranteId,
    [property: JsonPropertyName("tipo")] string Tipo,
    [property: JsonPropertyName("geolocalizacao")] GeoLocation Geolocalizacao,
    [property: JsonPropertyName("biometria_facial")] string? BiometriaFacial,
    [property: JsonPropertyName("localizacao_status")] string? LocalizacaoStatus,
    [property: JsonPropertyName("solicitacao_ajuste_id")] string? SolicitacaoAjusteId);

public record ApontamentoResponse(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("id_usuario")] string IdUsuario,
    [property: JsonPropertyName("cliente_id")] string ClienteId,
    [property: JsonPropertyName("cliente_nome")] string? ClienteNome,
    [property: JsonPropertyName("integrante_id")] string IntegranteId,
    [property: JsonPropertyName("integrante_nome")] string? IntegranteNome,
    [property: JsonPropertyName("tipo")] string Tipo,
    [property: JsonPropertyName("geolocalizacao")] GeoLocation Geolocalizacao,
    [property: JsonPropertyName("timestamp")] DateTime Timestamp,
    [property: JsonPropertyName("dentro_do_raio")] bool DentroDoRaio,
    [property: JsonPropertyName("biometria_verificada")] bool BiometriaVerificada,
    [property: JsonPropertyName("localizacao_status")] string LocalizacaoStatus,
    [property: JsonPropertyName("solicitacao_ajuste_id")] string? SolicitacaoAjusteId,
    [property: JsonPropertyName("created_at")] DateTime CreatedAt);

public record SyncRequest([property: JsonPropertyName("apontamentos")] IReadOnlyList<SyncApontamentoItem> Apontamentos);

public record SyncApontamentoItem(
    [property: JsonPropertyName("offline_id")] string OfflineId,
    [property: JsonPropertyName("id_cliente")] string IdCliente,
    [property: JsonPropertyName("id_integrante")] string IdIntegrante,
    [property: JsonPropertyName("tipo")] string Tipo,
    [property: JsonPropertyName("geolocalizacao")] GeoLocation Geolocalizacao,
    [property: JsonPropertyName("biometria_facial")] string? BiometriaFacial,
    [property: JsonPropertyName("timestamp")] string? Timestamp,
    [property: JsonPropertyName("liveness_verified")] bool LivenessVerified,
    [property: JsonPropertyName("offline_face_verified")] bool OfflineFaceVerified,
    [property: JsonPropertyName("offline_device_biometric_verified")] bool OfflineDeviceBiometricVerified,
    [property: JsonPropertyName("localizacao_status")] string? LocalizacaoStatus,
    [property: JsonPropertyName("solicitacao_ajuste_id")] string? SolicitacaoAjusteId);

public record SyncItemResult(
    [property: JsonPropertyName("offline_id")] string OfflineId,
    [property: JsonPropertyName("server_id")] string? ServerId,
    [property: JsonPropertyName("status")] string Status,
    [property: JsonPropertyName("message")] string? Message,
    [property: JsonPropertyName("biometria_verificada")] bool? BiometriaVerificada,
    [property: JsonPropertyName("dentro_do_raio")] bool? DentroDoRaio);

public record SolicitacaoAjusteCreate(
    [property: JsonPropertyName("cliente_id")] string ClienteId,
    [property: JsonPropertyName("nova_geolocalizacao")] GeoLocation NovaGeolocalizacao,
    [property: JsonPropertyName("motivo")] string? Motivo);

public record SolicitacaoAjusteBatidaCreate(
    [property: JsonPropertyName("cliente_id")] string ClienteId,
    [property: JsonPropertyName("integrante_id")] string IntegranteId,
    [property: JsonPropertyName("tipo")] string Tipo,
    [property: JsonPropertyName("timestamp")] string Timestamp,
    [property: JsonPropertyName("motivo")] string? Motivo);
